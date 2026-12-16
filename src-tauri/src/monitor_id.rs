//! 目標螢幕的識別碼。
//!
//! Windows 的顯示器名稱（`\\.\DISPLAY1`）是開機時依列舉順序分配的，重開機後可能互換，
//! 設定存這個名稱，彈窗就會跑到另一台螢幕。所以設定改存實體螢幕的裝置識別碼
//! （來自 EDID 與連接埠，重開機不變），要定位時再換成當下的顯示器名稱。
//! 舊設定存的是顯示器名稱，照舊用名稱比對。

/// 一台螢幕當下的系統名稱，以及它的穩定識別碼（拿不到就是 None）。
pub(crate) struct MonitorIdentity {
    pub name: String,
    pub stable_id: Option<String>,
}

/// 從 `EnumDisplayDevicesW(..., EDD_GET_DEVICE_INTERFACE_NAME)` 拿到的裝置介面路徑取出穩定識別碼，
/// 例如 `\\?\DISPLAY#ACI20F2#4&305051d6&0&UID41031#{e6f07b5f-...}` → `DISPLAY#ACI20F2#4&305051d6&0&UID41031`。
/// 拿掉開頭的 `\\?\` 與結尾的介面 GUID，讓長度留在設定欄位的 100 字上限內；超過上限就不用。
pub(crate) fn stable_id_from_interface_name(path: &str) -> Option<String> {
    let path = path.strip_prefix(r"\\?\").unwrap_or(path);
    let id = match path.rfind("#{") {
        Some(i) => &path[..i],
        None => path,
    };
    (!id.is_empty() && id.chars().count() <= 100).then(|| id.to_string())
}

/// 把設定裡的 targetScreenId 換成當下的系統顯示器名稱：先比穩定識別碼，比不到就當作舊格式的名稱。
pub(crate) fn resolve_target_name<'a>(target: &'a str, monitors: &'a [MonitorIdentity]) -> &'a str {
    monitors
        .iter()
        .find(|m| m.stable_id.as_deref() == Some(target))
        .map_or(target, |m| m.name.as_str())
}

/// 給設定選單用的值：有穩定識別碼就用它，沒有（例如 macOS）就用系統名稱。
pub(crate) fn option_id(name: &str, monitors: &[MonitorIdentity]) -> String {
    monitors
        .iter()
        .find(|m| m.name == name)
        .and_then(|m| m.stable_id.clone())
        .unwrap_or_else(|| name.to_string())
}

/// 列出目前接在桌面上的每台螢幕：系統名稱（`\\.\DISPLAYn`）與穩定識別碼。
#[cfg(target_os = "windows")]
pub(crate) fn current_identities() -> Vec<MonitorIdentity> {
    use windows_sys::Win32::Graphics::Gdi::{
        EnumDisplayDevicesW, DISPLAY_DEVICEW, DISPLAY_DEVICE_ACTIVE,
        DISPLAY_DEVICE_ATTACHED_TO_DESKTOP,
    };
    // 定義在 Win32_UI_WindowsAndMessaging，為了一個常數不多開 feature
    const EDD_GET_DEVICE_INTERFACE_NAME: u32 = 1;

    fn new_device() -> DISPLAY_DEVICEW {
        DISPLAY_DEVICEW { cb: std::mem::size_of::<DISPLAY_DEVICEW>() as u32, ..Default::default() }
    }
    fn wide(buf: &[u16]) -> String {
        let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        String::from_utf16_lossy(&buf[..end])
    }

    let mut out = Vec::new();
    // 第一層是顯示器輸出（`\\.\DISPLAYn`），第二層是接在該輸出上的實體螢幕
    for i in 0.. {
        let mut adapter = new_device();
        if unsafe { EnumDisplayDevicesW(std::ptr::null(), i, &mut adapter, 0) } == 0 {
            break;
        }
        if adapter.StateFlags & DISPLAY_DEVICE_ATTACHED_TO_DESKTOP == 0 {
            continue;
        }
        let mut stable_id = None;
        for j in 0.. {
            let mut monitor = new_device();
            let ok = unsafe {
                EnumDisplayDevicesW(
                    adapter.DeviceName.as_ptr(),
                    j,
                    &mut monitor,
                    EDD_GET_DEVICE_INTERFACE_NAME,
                )
            };
            if ok == 0 {
                break;
            }
            if monitor.StateFlags & DISPLAY_DEVICE_ACTIVE != 0 {
                stable_id = stable_id_from_interface_name(&wide(&monitor.DeviceID));
                if stable_id.is_some() {
                    break;
                }
            }
        }
        out.push(MonitorIdentity { name: wide(&adapter.DeviceName), stable_id });
    }
    out
}

/// macOS / Linux 的系統名稱是螢幕型號，不會因為重開機互換，沿用名稱即可。
#[cfg(not(target_os = "windows"))]
pub(crate) fn current_identities() -> Vec<MonitorIdentity> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    const ASUS_PATH: &str =
        r"\\?\DISPLAY#ACI20F2#4&305051d6&0&UID41031#{e6f07b5f-ee97-4a90-b076-33f57bf4eaa7}";
    const ASUS_ID: &str = "DISPLAY#ACI20F2#4&305051d6&0&UID41031";
    const LG_ID: &str = "DISPLAY#GSM5AB8#4&305051d6&0&UID4145";

    fn identity(name: &str, stable_id: Option<&str>) -> MonitorIdentity {
        MonitorIdentity { name: name.to_string(), stable_id: stable_id.map(str::to_string) }
    }

    #[test]
    fn stable_id_strips_prefix_and_interface_guid() {
        assert_eq!(stable_id_from_interface_name(ASUS_PATH).as_deref(), Some(ASUS_ID));
    }

    #[test]
    fn stable_id_rejects_empty_path() {
        assert_eq!(stable_id_from_interface_name(""), None);
        assert_eq!(stable_id_from_interface_name(r"\\?\#{e6f07b5f-ee97-4a90-b076-33f57bf4eaa7}"), None);
    }

    #[test]
    fn stable_id_rejects_ids_over_setting_length_limit() {
        let long = format!(r"\\?\DISPLAY#{}#{{guid}}", "X".repeat(100));
        assert_eq!(stable_id_from_interface_name(&long), None);
    }

    #[test]
    fn stored_stable_id_follows_monitor_after_names_swap() {
        // 選 ASUS 時它叫 DISPLAY1；重開機後 Windows 把名稱互換，ASUS 變成 DISPLAY2
        let after_reboot = [
            identity(r"\\.\DISPLAY1", Some(LG_ID)),
            identity(r"\\.\DISPLAY2", Some(ASUS_ID)),
        ];
        assert_eq!(resolve_target_name(ASUS_ID, &after_reboot), r"\\.\DISPLAY2");
    }

    #[test]
    fn legacy_name_setting_still_resolves_by_name() {
        let monitors = [
            identity(r"\\.\DISPLAY1", Some(ASUS_ID)),
            identity(r"\\.\DISPLAY2", Some(LG_ID)),
        ];
        assert_eq!(resolve_target_name(r"\\.\DISPLAY2", &monitors), r"\\.\DISPLAY2");
    }

    #[test]
    fn option_id_prefers_stable_id() {
        let monitors = [identity(r"\\.\DISPLAY1", Some(ASUS_ID))];
        assert_eq!(option_id(r"\\.\DISPLAY1", &monitors), ASUS_ID);
    }

    #[test]
    fn option_id_falls_back_to_name_without_stable_id() {
        let monitors = [identity("DELL U2720Q", None)];
        assert_eq!(option_id("DELL U2720Q", &monitors), "DELL U2720Q");
    }

    // 讀這台電腦實際接的螢幕（CI 沒有螢幕），手動執行：
    // cargo test --lib current_identities -- --ignored --nocapture
    #[cfg(target_os = "windows")]
    #[test]
    #[ignore]
    fn current_identities_reads_real_monitors() {
        let monitors = current_identities();
        for m in &monitors {
            println!("{} => {:?}", m.name, m.stable_id);
        }
        assert!(!monitors.is_empty());
        assert!(monitors.iter().all(|m| m.stable_id.is_some()));
    }
}
