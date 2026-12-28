//! Lightweight GitHub Releases update checker and NSIS installer launcher.
//!
//! Checks `fleur-n/ai-usage-limits-widget` releases on demand or quietly in the
//! background, never displays popups, and hands installed builds off to the
//! official NSIS setup executable (while opening the release page for portable
//! builds).

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

const LATEST_RELEASE_URL: &str =
    "https://api.github.com/repos/fleur-n/ai-usage-limits-widget/releases/latest";
const RELEASES_BASE_URL: &str = "https://github.com/fleur-n/ai-usage-limits-widget/releases/";
const DOWNLOAD_BASE_URL: &str =
    "https://github.com/fleur-n/ai-usage-limits-widget/releases/download/";
const RELEASES_FALLBACK_URL: &str =
    "https://github.com/fleur-n/ai-usage-limits-widget/releases/latest";
const USER_AGENT: &str = concat!("ai-quota-deck/", env!("CARGO_PKG_VERSION"));
const CHECK_TIMEOUT_SECONDS: u64 = 10;
const DOWNLOAD_TIMEOUT_SECONDS: u64 = 120;
const MAX_INSTALLER_BYTES: usize = 128 * 1024 * 1024;

static LAST_UPDATE: Mutex<Option<UpdateInfo>> = Mutex::new(None);
static INSTALL_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

struct InstallGuard;

impl InstallGuard {
    fn acquire() -> Option<Self> {
        INSTALL_IN_FLIGHT
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| Self)
    }
}

impl Drop for InstallGuard {
    fn drop(&mut self) {
        INSTALL_IN_FLIGHT.store(false, Ordering::Release);
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_url: String,
    pub installer_url: Option<String>,
    pub installer_name: Option<String>,
    pub is_portable: bool,
}

#[derive(Deserialize)]
struct GitHubRelease {
    tag_name: String,
    #[serde(default)]
    html_url: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    assets: Vec<GitHubAsset>,
}

#[derive(Deserialize)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
}

fn parse_semver(raw: &str) -> Option<(u64, u64, u64, bool)> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    if trimmed.is_empty() {
        return None;
    }
    let without_build = trimmed.split('+').next().unwrap_or(trimmed);
    let mut parts = without_build.splitn(2, '-');
    let core = parts.next()?;
    let is_stable = parts.next().is_none();

    let mut nums = core.split('.');
    let major = nums.next()?.parse::<u64>().ok()?;
    let minor = nums.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch = nums.next().unwrap_or("0").parse::<u64>().ok()?;
    if nums.next().is_some() {
        return None;
    }
    Some((major, minor, patch, is_stable))
}

fn is_newer_version(current: &str, latest: &str) -> bool {
    match (parse_semver(current), parse_semver(latest)) {
        (Some(cur), Some(lat)) => lat > cur,
        _ => false,
    }
}

fn normalized_version(tag: &str) -> String {
    tag.trim().trim_start_matches(['v', 'V']).to_string()
}

fn is_safe_asset_name(name: &str) -> bool {
    !name.is_empty()
        && !name.contains("..")
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains(':')
        && name.chars().all(|c| !c.is_control())
}

fn select_setup_asset(assets: &[GitHubAsset], target_arch: &str) -> Option<(String, String)> {
    let candidates: Vec<&GitHubAsset> = assets
        .iter()
        .filter(|asset| {
            let lower = asset.name.to_ascii_lowercase();
            lower.ends_with("-setup.exe")
                && is_safe_asset_name(&asset.name)
                && asset.browser_download_url.starts_with(DOWNLOAD_BASE_URL)
        })
        .collect();

    let arch_needle = match target_arch {
        "aarch64" => "arm64",
        _ => "x64",
    };

    let chosen = candidates
        .iter()
        .find(|asset| asset.name.to_ascii_lowercase().contains(arch_needle))
        .or_else(|| candidates.first())?;

    Some((chosen.name.clone(), chosen.browser_download_url.clone()))
}

fn is_portable_exe(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.to_ascii_lowercase().contains("portable"))
}

fn running_portable() -> bool {
    std::env::current_exe()
        .map(|path| is_portable_exe(&path))
        .unwrap_or(false)
}

fn validated_release_url(url: &str) -> String {
    if url.starts_with(RELEASES_BASE_URL) {
        url.to_string()
    } else {
        RELEASES_FALLBACK_URL.to_string()
    }
}

fn build_update_info(
    current_version: &str,
    release: GitHubRelease,
    is_portable: bool,
    target_arch: &str,
) -> UpdateInfo {
    let latest_version = normalized_version(&release.tag_name);
    let update_available =
        !release.draft && !release.prerelease && is_newer_version(current_version, &latest_version);
    let release_url = validated_release_url(&release.html_url);
    let (installer_name, installer_url) = match select_setup_asset(&release.assets, target_arch) {
        Some((name, url)) => (Some(name), Some(url)),
        None => (None, None),
    };

    UpdateInfo {
        current_version: normalized_version(current_version),
        latest_version,
        update_available,
        release_url,
        installer_url,
        installer_name,
        is_portable,
    }
}

fn http_client(timeout_seconds: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(timeout_seconds))
        .build()
        .map_err(|error| format!("could not build HTTP client: {error}"))
}

pub async fn check() -> Result<UpdateInfo, String> {
    let client = http_client(CHECK_TIMEOUT_SECONDS)?;
    let response = client
        .get(LATEST_RELEASE_URL)
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .send()
        .await
        .map_err(|error| format!("update check failed: {error}"))?;

    if !response.status().is_success() {
        return Err(format!(
            "GitHub release check returned HTTP {}",
            response.status().as_u16()
        ));
    }

    let release: GitHubRelease = response
        .json()
        .await
        .map_err(|error| format!("could not parse GitHub release metadata: {error}"))?;

    let info = build_update_info(
        env!("CARGO_PKG_VERSION"),
        release,
        running_portable(),
        std::env::consts::ARCH,
    );

    if let Ok(mut guard) = LAST_UPDATE.lock() {
        *guard = Some(info.clone());
    }

    Ok(info)
}

fn cached_update() -> Option<UpdateInfo> {
    LAST_UPDATE.lock().ok().and_then(|guard| guard.clone())
}

fn temp_installer_path(asset_name: &str) -> PathBuf {
    std::env::temp_dir().join(format!("ai-quota-deck-update-{asset_name}"))
}

fn write_verified_installer(bytes: &[u8], dest: &Path) -> Result<(), String> {
    if bytes.len() < 2 || &bytes[..2] != b"MZ" {
        return Err("downloaded file is not a valid Windows executable".to_string());
    }
    if bytes.len() > MAX_INSTALLER_BYTES {
        return Err("downloaded installer exceeds expected size limit".to_string());
    }
    let part = dest.with_extension(format!("part-{}", std::process::id()));
    std::fs::write(&part, bytes)
        .map_err(|error| format!("cannot write {}: {error}", part.display()))?;
    let _ = std::fs::remove_file(dest);
    std::fs::rename(&part, dest).map_err(|error| {
        let _ = std::fs::remove_file(&part);
        format!("cannot stage {}: {error}", dest.display())
    })
}

pub async fn install(app: &AppHandle) -> Result<String, String> {
    let _guard = InstallGuard::acquire()
        .ok_or_else(|| "an update is already in progress".to_string())?;

    let info = match cached_update() {
        Some(cached) if cached.update_available => cached,
        _ => check().await?,
    };

    if !info.update_available {
        return Err("AI Quota Deck is already up to date.".to_string());
    }

    let Some(installer_url) = info
        .installer_url
        .as_deref()
        .filter(|url| url.starts_with(DOWNLOAD_BASE_URL))
    else {
        app.opener()
            .open_url(&info.release_url, None::<&str>)
            .map_err(|error| format!("cannot open release page: {error}"))?;
        return Ok("opened_release".to_string());
    };

    if info.is_portable {
        app.opener()
            .open_url(&info.release_url, None::<&str>)
            .map_err(|error| format!("cannot open release page: {error}"))?;
        return Ok("opened_release".to_string());
    }

    let asset_name = info
        .installer_name
        .as_deref()
        .filter(|name| is_safe_asset_name(name))
        .unwrap_or("setup.exe");

    let client = http_client(DOWNLOAD_TIMEOUT_SECONDS)?;
    let response = client
        .get(installer_url)
        .send()
        .await
        .map_err(|error| format!("installer download failed: {error}"))?;

    if !response.status().is_success() {
        return Err(format!(
            "installer download returned HTTP {}",
            response.status().as_u16()
        ));
    }

    if let Some(len) = response.content_length() {
        if len > MAX_INSTALLER_BYTES as u64 {
            return Err("installer download exceeds expected size limit".to_string());
        }
    }

    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("failed reading installer download: {error}"))?;

    let dest = temp_installer_path(asset_name);
    write_verified_installer(&bytes, &dest)?;

    #[cfg(windows)]
    {
        std::process::Command::new(&dest)
            .spawn()
            .map_err(|error| format!("cannot launch installer {}: {error}", dest.display()))?;
        app.exit(0);
        Ok("launched_installer".to_string())
    }

    #[cfg(not(windows))]
    {
        let _ = dest;
        app.opener()
            .open_url(&info.release_url, None::<&str>)
            .map_err(|error| format!("cannot open release page: {error}"))?;
        Ok("opened_release".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_versions_accurately() {
        assert!(is_newer_version("0.4.2", "0.4.3"));
        assert!(is_newer_version("0.4.2", "v0.5.0"));
        assert!(is_newer_version("0.4.2", "1.0.0"));
        assert!(is_newer_version("0.4.9", "0.4.10"));
        assert!(is_newer_version("0.4.3-rc.1", "0.4.3"));
        assert!(!is_newer_version("0.4.2", "0.4.2"));
        assert!(!is_newer_version("0.4.2", "v0.4.2"));
        assert!(!is_newer_version("0.4.3", "0.4.2"));
        assert!(!is_newer_version("0.4.3", "0.4.3-rc.1"));
        assert!(!is_newer_version("0.4.2", "not-a-version"));
    }

    #[test]
    fn selects_matching_setup_exe_from_trusted_repo_only() {
        let release = GitHubRelease {
            tag_name: "v0.4.3".to_string(),
            html_url: "https://github.com/fleur-n/ai-usage-limits-widget/releases/tag/v0.4.3"
                .to_string(),
            draft: false,
            prerelease: false,
            assets: vec![
                GitHubAsset {
                    name: "AI-Quota-Deck_0.4.3_x64-portable.exe".to_string(),
                    browser_download_url:
                        "https://github.com/fleur-n/ai-usage-limits-widget/releases/download/v0.4.3/AI-Quota-Deck_0.4.3_x64-portable.exe"
                            .to_string(),
                },
                GitHubAsset {
                    name: "AI.Quota.Deck_0.4.3_x64-setup.exe".to_string(),
                    browser_download_url:
                        "https://github.com/fleur-n/ai-usage-limits-widget/releases/download/v0.4.3/AI.Quota.Deck_0.4.3_x64-setup.exe"
                            .to_string(),
                },
                GitHubAsset {
                    name: "AI.Quota.Deck_0.4.3_x64_en-US.msi".to_string(),
                    browser_download_url:
                        "https://github.com/fleur-n/ai-usage-limits-widget/releases/download/v0.4.3/AI.Quota.Deck_0.4.3_x64_en-US.msi"
                            .to_string(),
                },
            ],
        };

        let info = build_update_info("0.4.2", release, false, "x86_64");
        assert!(info.update_available);
        assert_eq!(info.current_version, "0.4.2");
        assert_eq!(info.latest_version, "0.4.3");
        assert_eq!(
            info.installer_name.as_deref(),
            Some("AI.Quota.Deck_0.4.3_x64-setup.exe")
        );
        assert_eq!(
            info.installer_url.as_deref(),
            Some("https://github.com/fleur-n/ai-usage-limits-widget/releases/download/v0.4.3/AI.Quota.Deck_0.4.3_x64-setup.exe")
        );
    }

    #[test]
    fn rejects_untrusted_download_urls_and_path_traversal_names() {
        let assets = vec![
            GitHubAsset {
                name: "../evil-setup.exe".to_string(),
                browser_download_url:
                    "https://github.com/fleur-n/ai-usage-limits-widget/releases/download/v0.4.3/evil-setup.exe"
                        .to_string(),
            },
            GitHubAsset {
                name: "AI.Quota.Deck_0.4.3_x64-setup.exe".to_string(),
                browser_download_url: "https://evil.example/AI.Quota.Deck_0.4.3_x64-setup.exe"
                    .to_string(),
            },
        ];
        assert!(select_setup_asset(&assets, "x86_64").is_none());
    }

    #[test]
    fn detects_portable_executables_by_filename() {
        assert!(is_portable_exe(Path::new(
            r"C:\Tools\AI-Quota-Deck_0.4.2_x64-portable.exe"
        )));
        assert!(!is_portable_exe(Path::new(
            r"C:\Users\me\AppData\Local\AI Quota Deck\ai-quota-deck.exe"
        )));
    }

    #[test]
    fn rejects_non_pe_installer_payloads() {
        let dest = std::env::temp_dir().join("ai-quota-deck-bad-installer.exe");
        assert!(write_verified_installer(b"<html>404</html>", &dest).is_err());
        assert!(!dest.exists());
    }
}
