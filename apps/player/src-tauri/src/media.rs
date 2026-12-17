//! Opaque, account-scoped media names. Never accept an arbitrary filesystem path from the WebView.
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
};
use tauri::Manager;

fn resolve(root: &Path, path: &str) -> io::Result<PathBuf> {
    let invalid = || io::Error::from(io::ErrorKind::InvalidInput);
    let (account, file) = path.split_once('/').ok_or_else(invalid)?;
    let (stem, extension) = file.split_once('.').ok_or_else(invalid)?;
    if account.len() != 32
        || !account.bytes().all(|c| c.is_ascii_hexdigit())
        || stem.len() != 36
        || !stem.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-')
        || !matches!(extension, "mp3" | "part" | "img")
    {
        return Err(invalid());
    }
    let dir = root.join(account);
    let dest = dir.join(file);
    if root.is_symlink() || dir.is_symlink() || dest.is_symlink() {
        return Err(invalid());
    }
    fs::create_dir_all(&dir)?;
    Ok(dest)
}

#[derive(serde::Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum Operation {
    Size,
    Head { count: u32 },
    Write { data: Vec<u8>, append: bool },
    Rename { to: String },
    Remove,
    Checksum,
    Location,
    Free,
}

fn perform(root: &Path, path: &str, operation: Operation) -> io::Result<Value> {
    use Operation::*;
    let file = if matches!(operation, Free) {
        fs::create_dir_all(root)?;
        root.to_path_buf()
    } else {
        resolve(root, path)?
    };
    match operation {
        Size => match fs::metadata(file) {
            Ok(m) => return Ok(json!(m.len())),
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Value::Null),
            Err(e) => return Err(e),
        },
        Head { count } => {
            let mut data = Vec::new();
            match fs::File::open(file) {
                Ok(f) => {
                    f.take(u64::from(count.min(65536))).read_to_end(&mut data)?;
                    return Ok(json!(data));
                }
                Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Value::Null),
                Err(e) => return Err(e),
            }
        }
        Write { data, append } => {
            if file.extension().is_some_and(|ext| ext == "mp3") {
                return Err(io::ErrorKind::InvalidInput.into());
            }
            fs::OpenOptions::new()
                .write(true)
                .create(true)
                .append(append)
                .truncate(!append)
                .open(file)?
                .write_all(&data)?;
        }
        Rename { to } => {
            let target = resolve(root, &to)?;
            if target != file.with_extension("mp3")
                || file.extension().is_none_or(|ext| ext != "part")
            {
                return Err(io::ErrorKind::InvalidInput.into());
            }
            fs::rename(file, target)?;
        }
        Remove => match fs::remove_file(file) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        },
        Checksum => {
            let mut stream = fs::File::open(file)?;
            let mut hash = Sha256::new();
            let mut buf = [0u8; 65536];
            loop {
                let n = stream.read(&mut buf)?;
                if n == 0 {
                    break;
                }
                hash.update(&buf[..n]);
            }
            return Ok(json!(hash.finalize().iter().fold(
                String::with_capacity(64),
                |mut text, byte| {
                    use std::fmt::Write;
                    let _ = write!(text, "{byte:02x}");
                    text
                }
            )));
        }
        Location => return Ok(json!(file)),
        #[cfg(unix)]
        Free => {
            let info = rustix::fs::statvfs(root)?;
            return Ok(json!(info.f_bavail.saturating_mul(info.f_frsize)));
        }
        #[cfg(not(unix))]
        Free => return Err(io::ErrorKind::Unsupported.into()),
    }
    Ok(Value::Null)
}

#[tauri::command]
pub async fn media_file(
    app: tauri::AppHandle,
    path: String,
    operation: Operation,
) -> Result<Value, String> {
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "storage")?
        .join("media");
    tauri::async_runtime::spawn_blocking(move || perform(&root, &path, operation))
        .await
        .map_err(|_| "storage")?
        .map_err(|e| {
            match e.kind() {
                io::ErrorKind::StorageFull => "full",
                _ => "storage",
            }
            .to_owned()
        })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scope_and_file_are_validated() {
        let root = std::env::temp_dir().join(format!("muri-media-{}", std::process::id()));
        let key = "0123456789abcdeffedcba9876543210";
        let stem = "12345678-1234-1234-1234-123456789abc";
        let file = format!("{key}/{stem}.part");
        assert!(resolve(&root, &file).is_ok());
        perform(
            &root,
            &file,
            Operation::Write {
                data: b"abc".to_vec(),
                append: false,
            },
        )
        .unwrap();
        assert_eq!(
            perform(&root, &file, Operation::Checksum).unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        let target = file.replace(".part", ".mp3");
        perform(&root, &file, Operation::Rename { to: target.clone() }).unwrap();
        assert_eq!(perform(&root, &target, Operation::Size).unwrap(), 3);
        for invalid in [
            "../config",
            "./cache",
            "/tmp/a",
            &format!("{key}/../{stem}.mp3"),
            &format!("{key}/other.bin"),
            &format!("{key}/.mp3"),
        ] {
            assert!(resolve(&root, invalid).is_err());
        }
        let _ = std::fs::remove_dir_all(root);
    }
}
