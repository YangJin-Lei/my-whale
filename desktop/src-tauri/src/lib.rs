use std::fs::File;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::process::Command;
use std::sync::Mutex;
use std::time::Duration;
use serde::Serialize;
use tauri_plugin_opener::OpenerExt;

mod local_cache;
mod local_tts;

const ALLOWED_RELEASE_PATH_PREFIX: &str = "/YangJin-Lei/my-whale/releases/download/";
const ALLOWED_MIRROR_PREFIX: &str = "/https://github.com/YangJin-Lei/my-whale/releases/download/";
const MIN_VALID_INSTALLER_BYTES: u64 = 500_000;

fn is_allowed_release_url(raw: &str) -> bool {
    let url = raw.trim();
    if !url.starts_with("https://")
        || url.contains('?')
        || url.contains('#')
        || url.contains('@')
        || url.chars().any(|c| c.is_whitespace())
    {
        return false;
    }
    let valid_ext = url.ends_with(".exe") || url.ends_with(".msi") || url.ends_with(".dmg");
    if !valid_ext {
        return false;
    }
    let rest = &url["https://".len()..];
    let Some((host, path)) = rest.split_once('/') else {
        return false;
    };
    if host.is_empty() || host.contains(':') {
        return false;
    }
    let normalized_path = format!("/{}", path);
    if host.eq_ignore_ascii_case("github.com") {
        return normalized_path.starts_with(ALLOWED_RELEASE_PATH_PREFIX);
    }
    normalized_path.starts_with(ALLOWED_MIRROR_PREFIX)
}

const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

fn sha256_compress(state: &mut [u32; 8], block: &[u8; 64]) {
    let mut w = [0u32; 64];
    for i in 0..16 {
        w[i] = u32::from_be_bytes([
            block[i * 4],
            block[i * 4 + 1],
            block[i * 4 + 2],
            block[i * 4 + 3],
        ]);
    }
    for i in 16..64 {
        let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
        let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
        w[i] = w[i - 16]
            .wrapping_add(s0)
            .wrapping_add(w[i - 7])
            .wrapping_add(s1);
    }
    let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = *state;
    for i in 0..64 {
        let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
        let ch = (e & f) ^ ((!e) & g);
        let temp1 = h
            .wrapping_add(s1)
            .wrapping_add(ch)
            .wrapping_add(SHA256_K[i])
            .wrapping_add(w[i]);
        let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
        let maj = (a & b) ^ (a & c) ^ (b & c);
        let temp2 = s0.wrapping_add(maj);

        h = g;
        g = f;
        f = e;
        e = d.wrapping_add(temp1);
        d = c;
        c = b;
        b = a;
        a = temp1.wrapping_add(temp2);
    }
    state[0] = state[0].wrapping_add(a);
    state[1] = state[1].wrapping_add(b);
    state[2] = state[2].wrapping_add(c);
    state[3] = state[3].wrapping_add(d);
    state[4] = state[4].wrapping_add(e);
    state[5] = state[5].wrapping_add(f);
    state[6] = state[6].wrapping_add(g);
    state[7] = state[7].wrapping_add(h);
}

#[cfg(test)]
fn sha256_bytes_hex(bytes: &[u8]) -> String {
    let mut state: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];
    let mut buf = [0u8; 64];
    let mut filled = 0usize;
    for &b in bytes {
        buf[filled] = b;
        filled += 1;
        if filled == 64 {
            sha256_compress(&mut state, &buf);
            filled = 0;
        }
    }
    let bit_len = (bytes.len() as u64).wrapping_mul(8);
    buf[filled] = 0x80;
    filled += 1;
    if filled > 56 {
        buf[filled..].fill(0);
        sha256_compress(&mut state, &buf);
        filled = 0;
    }
    buf[filled..56].fill(0);
    buf[56..64].copy_from_slice(&bit_len.to_be_bytes());
    sha256_compress(&mut state, &buf);

    let mut hex = String::with_capacity(64);
    for word in state {
        hex.push_str(&format!("{:08x}", word));
    }
    hex
}

fn sha256_file_hex(path: &PathBuf) -> Result<String, String> {
    let mut file = File::open(path).map_err(|err| err.to_string())?;
    let mut state: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];
    let mut buf = [0u8; 64];
    let mut filled = 0usize;
    let mut total_bytes: u64 = 0;
    let mut chunk = [0u8; 16 * 1024];

    loop {
        let n = file.read(&mut chunk).map_err(|err| err.to_string())?;
        if n == 0 {
            break;
        }
        total_bytes = total_bytes.saturating_add(n as u64);
        for &b in &chunk[..n] {
            buf[filled] = b;
            filled += 1;
            if filled == 64 {
                sha256_compress(&mut state, &buf);
                filled = 0;
            }
        }
    }

    let bit_len = total_bytes.wrapping_mul(8);
    buf[filled] = 0x80;
    filled += 1;
    if filled > 56 {
        buf[filled..].fill(0);
        sha256_compress(&mut state, &buf);
        filled = 0;
    }
    buf[filled..56].fill(0);
    buf[56..64].copy_from_slice(&bit_len.to_be_bytes());
    sha256_compress(&mut state, &buf);

    let mut hex = String::with_capacity(64);
    for word in state {
        hex.push_str(&format!("{:08x}", word));
    }
    Ok(hex)
}

fn verify_installer_magic(path: &PathBuf, file_name: &str) -> Result<(), String> {
    let mut file = File::open(path).map_err(|err| err.to_string())?;
    let meta = file.metadata().map_err(|err| err.to_string())?;
    let len = meta.len();
    let mut head = [0u8; 16];
    let n = file.read(&mut head).map_err(|err| err.to_string())?;

    if file_name.ends_with(".exe") {
        if n >= 2 && &head[..2] == b"MZ" {
            return Ok(());
        }
        return Err("Installer signature header invalid for .exe".to_string());
    }
    if file_name.ends_with(".msi") {
        let ole = [0xD0u8, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
        if n >= 8 && head[..8] == ole {
            return Ok(());
        }
        return Err("Installer header invalid for .msi".to_string());
    }
    if file_name.ends_with(".dmg") {
        if (n >= 4 && (&head[..4] == b"xar!" || &head[..3] == b"BZh"))
            || (n >= 2 && &head[..2] == b"\x78\x01")
        {
            return Ok(());
        }
        if len >= 512 {
            use std::io::{Seek, SeekFrom};
            if file.seek(SeekFrom::End(-512)).is_ok() {
                let mut trailer = [0u8; 4];
                if file.read_exact(&mut trailer).is_ok() && &trailer == b"koly" {
                    return Ok(());
                }
            }
        }
        return Err("Installer header invalid for .dmg".to_string());
    }
    Err("Unsupported installer extension".to_string())
}

#[derive(Clone, Serialize, Default)]
struct UpdateProgressState {
    active: bool,
    progress: i32,
    received: u64,
    total: u64,
}

struct UpdateProgressHolder(Mutex<UpdateProgressState>);

#[tauri::command]
fn open_external_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("Only http/https URLs are allowed".to_string());
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn get_desktop_target() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    }
}

#[tauri::command]
fn get_update_progress(state: tauri::State<'_, UpdateProgressHolder>) -> UpdateProgressState {
    state
        .0
        .lock()
        .map(|guard| guard.clone())
        .unwrap_or_default()
}

fn is_safe_installer_name(name: &str) -> bool {
    if name.is_empty() || name.contains('/') || name.contains('\\') || name.contains("..") {
        return false;
    }
    name.ends_with(".exe") || name.ends_with(".msi") || name.ends_with(".dmg")
}

fn set_progress(holder: &UpdateProgressHolder, next: UpdateProgressState) {
    if let Ok(mut guard) = holder.0.lock() {
        *guard = next;
    }
}

async fn download_candidate(
    client: &reqwest::Client,
    url: &str,
    dest_path: &PathBuf,
    file_name: &str,
    expected_sha256: Option<&str>,
    holder: &UpdateProgressHolder,
) -> Result<(), String> {
    let part_path = dest_path.with_extension("part");
    let mut response = client
        .get(url)
        .header("User-Agent", "my-whale-desktop-updater")
        .send()
        .await
        .map_err(|err| err.to_string())?;

    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status()));
    }

    let ct = response
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if ct.starts_with("text/") || ct.contains("application/json") || ct.contains("application/xml") {
        return Err(format!("Unexpected content type: {}", ct));
    }

    let total = response.content_length().unwrap_or(0);
    let mut received: u64 = 0;
    let mut file = File::create(&part_path).map_err(|err| err.to_string())?;

    while let Some(chunk) = response.chunk().await.map_err(|err| err.to_string())? {
        file.write_all(&chunk).map_err(|err| err.to_string())?;
        received += chunk.len() as u64;
        let progress = if total > 0 {
            ((received.saturating_mul(100)) / total).min(100) as i32
        } else {
            -1
        };
        set_progress(
            holder,
            UpdateProgressState {
                active: true,
                progress,
                received,
                total,
            },
        );
    }

    file.flush().map_err(|err| err.to_string())?;
    drop(file);

    if total > 0 && received != total {
        let _ = std::fs::remove_file(&part_path);
        return Err("Incomplete installer download".to_string());
    }

    if received < MIN_VALID_INSTALLER_BYTES {
        let _ = std::fs::remove_file(&part_path);
        return Err("Downloaded installer is smaller than expected".to_string());
    }

    if let Err(err) = verify_installer_magic(&part_path, file_name) {
        let _ = std::fs::remove_file(&part_path);
        return Err(err);
    }

    if let Some(expected) = expected_sha256 {
        let clean_expected = expected.trim().to_ascii_lowercase();
        if clean_expected.len() == 64 && clean_expected.chars().all(|c| c.is_ascii_hexdigit()) {
            let actual = sha256_file_hex(&part_path)?;
            if actual != clean_expected {
                let _ = std::fs::remove_file(&part_path);
                return Err("Installer SHA-256 verification failed".to_string());
            }
        }
    }

    if dest_path.exists() {
        let _ = std::fs::remove_file(dest_path);
    }
    std::fs::rename(&part_path, dest_path).map_err(|err| err.to_string())?;
    Ok(())
}

#[tauri::command]
async fn download_and_install_update(
    app: tauri::AppHandle,
    state: tauri::State<'_, UpdateProgressHolder>,
    urls: Vec<String>,
    file_name: String,
    expected_sha256: Option<String>,
) -> Result<(), String> {
    if !is_safe_installer_name(&file_name) {
        return Err("Invalid installer filename".to_string());
    }

    let candidates: Vec<String> = urls
        .into_iter()
        .map(|u| u.trim().to_string())
        .filter(|u| is_allowed_release_url(u))
        .collect();
    if candidates.is_empty() {
        return Err("No valid release URL provided".to_string());
    }

    if let Ok(guard) = state.0.lock() {
        if guard.active {
            return Err("Update download already in progress".to_string());
        }
    }

    set_progress(
        &state,
        UpdateProgressState {
            active: true,
            progress: 0,
            received: 0,
            total: 0,
        },
    );

    let dest_dir = std::env::temp_dir().join("my-whale-updates");
    if let Err(err) = std::fs::create_dir_all(&dest_dir) {
        set_progress(&state, UpdateProgressState::default());
        return Err(err.to_string());
    }
    let dest_path = dest_dir.join(&file_name);

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|err| {
            set_progress(&state, UpdateProgressState::default());
            err.to_string()
        })?;

    let mut last_err = String::from("Download failed");
    let mut downloaded = false;

    for url in candidates {
        match download_candidate(
            &client,
            &url,
            &dest_path,
            &file_name,
            expected_sha256.as_deref(),
            &state,
        )
        .await
        {
            Ok(()) => {
                downloaded = true;
                break;
            }
            Err(err) => {
                last_err = err;
            }
        }
    }

    if !downloaded {
        set_progress(&state, UpdateProgressState::default());
        return Err(last_err);
    }

    set_progress(
        &state,
        UpdateProgressState {
            active: false,
            progress: 100,
            received: 0,
            total: 0,
        },
    );

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&dest_path)
            .spawn()
            .map_err(|err| err.to_string())?;
        return Ok(());
    }

    #[cfg(not(target_os = "macos"))]
    {
        Command::new(&dest_path)
            .spawn()
            .map_err(|err| err.to_string())?;
        app.exit(0);
        Ok(())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(UpdateProgressHolder(Mutex::new(UpdateProgressState::default())))
        .manage(local_cache::CacheServerHolder::default())
        .manage(local_tts::LocalTtsHolder::default())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            open_external_url,
            get_desktop_target,
            get_update_progress,
            download_and_install_update,
            local_cache::start_cache_server,
            local_cache::stop_cache_server,
            local_cache::get_cache_server_status,
            local_tts::tts_get_status,
            local_tts::tts_prewarm,
            local_tts::tts_synthesize,
            local_tts::tts_download_model,
            local_tts::tts_delete_model
        ])
        .run(tauri::generate_context!())
        .expect("error while running my-whale desktop application");
}

#[cfg(test)]
mod updater_tests {
    use super::*;

    #[test]
    fn validates_release_urls_strictly() {
        assert!(is_allowed_release_url(
            "https://github.com/YangJin-Lei/my-whale/releases/download/v0.2.1/my-whale_0.2.1_x64-setup.exe"
        ));
        assert!(is_allowed_release_url(
            "https://ghfast.top/https://github.com/YangJin-Lei/my-whale/releases/download/v0.2.1/my-whale_0.2.1_x64-setup.exe"
        ));
        assert!(!is_allowed_release_url(
            "https://evil.example/a/b/https://github.com/YangJin-Lei/my-whale/releases/download/v0.2.1/foo.exe"
        ));
        assert!(!is_allowed_release_url(
            "https://github.com@evil.example/YangJin-Lei/my-whale/releases/download/v0.2.1/foo.exe"
        ));
        assert!(!is_allowed_release_url(
            "http://github.com/YangJin-Lei/my-whale/releases/download/v0.2.1/foo.exe"
        ));
    }

    #[test]
    fn computes_standard_sha256() {
        assert_eq!(
            sha256_bytes_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn checks_installer_magic_bytes() {
        let tmp = std::env::temp_dir().join("my-whale-test-magic.exe");
        std::fs::write(&tmp, b"MZ\x90\x00test").expect("write exe");
        assert!(verify_installer_magic(&tmp, "app.exe").is_ok());
        std::fs::write(&tmp, b"<html>error</html>").expect("write html");
        assert!(verify_installer_magic(&tmp, "app.exe").is_err());
        let _ = std::fs::remove_file(&tmp);
    }
}
