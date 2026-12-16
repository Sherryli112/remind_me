mod local_api;
mod local_scheduler;
mod local_store;
mod monitor_id;
mod popup;
mod popup_manager;
mod scheduler;
mod session;
mod tray;

use std::sync::Mutex;
use crate::popup::calc_popup_position;
use tauri::{Manager, WindowEvent};
use tauri_plugin_autostart::ManagerExt;

/// 雲端 API 位址在「編譯時」決定：release build 設定環境變數 REMINDME_API_BASE_URL，
/// 跟前端的 NEXT_PUBLIC_API_BASE_URL 指向同一個網址；沒設就打本機開發用後端。
fn api_base_url() -> &'static str {
    option_env!("REMINDME_API_BASE_URL")
        .filter(|v| !v.is_empty())
        .unwrap_or("http://localhost:3000")
        .trim_end_matches('/')
}

#[tauri::command]
fn get_autostart(app: tauri::AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn set_autostart(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    let manager = app.autolaunch();
    if enabled {
        manager.enable().map_err(|e| e.to_string())
    } else {
        manager.disable().map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn get_pending_reminders(
    state: tauri::State<'_, popup_manager::PopupManagerState>,
) -> Vec<popup::DueReminder> {
    state.pending.lock().unwrap().clone()
}

/// 前端延後/關閉一則提醒後呼叫這個，把它從 pending 移除——避免 get_pending_reminders
/// 在視窗重新載入時，把已經處理過的提醒又拿出來重新顯示一次。
#[tauri::command]
fn acknowledge_reminder(
    id: String,
    state: tauri::State<'_, popup_manager::PopupManagerState>,
) -> Result<(), String> {
    state.pending.lock().unwrap().retain(|r| r.id != id);
    Ok(())
}

#[derive(serde::Serialize)]
struct MonitorOption {
    /// 存進 DisplaySetting.targetScreenId 的值：重開機不變的螢幕識別碼（拿不到時是 name）
    id: String,
    /// 系統當下的顯示器名稱，Windows 上重開機後可能變
    name: String,
    width: u32,
    height: u32,
}

/// 顯示工具「目標螢幕」選單的選項。不用前端的 availableMonitors()：它只給得出會變動的顯示器名稱。
#[tauri::command]
fn list_monitors(app: tauri::AppHandle) -> Result<Vec<MonitorOption>, String> {
    let identities = monitor_id::current_identities();
    let monitors = app.available_monitors().map_err(|e| e.to_string())?;
    Ok(monitors
        .into_iter()
        .enumerate()
        .map(|(i, m)| {
            let name = m.name().cloned().unwrap_or_else(|| format!("monitor-{i}"));
            MonitorOption {
                id: monitor_id::option_id(&name, &identities),
                name,
                width: m.size().width,
                height: m.size().height,
            }
        })
        .collect())
}

#[tauri::command]
fn resize_popup(
    app: tauri::AppHandle,
    width: f64,
    height: f64,
    corner: String,
    target_screen_id: Option<String>,
) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("popup-manager") {
        let (x, y) = calc_popup_position(&app, width, height, &corner, target_screen_id.as_deref());
        window.set_size(tauri::LogicalSize::new(width, height)).map_err(|e| e.to_string())?;
        // 已知 Tauri/WebView2 在 Windows 11 上的問題：透明視窗 resize 後，尺寸差異的
        // 那塊區域殘留白色像素、沒有正確清成透明（tauri-apps/tauri#10318）。
        // 微調一次尺寸再立刻改回來，強制 WebView2 完整重繪一次來清掉殘影。
        #[cfg(target_os = "windows")]
        {
            let _ = window.set_size(tauri::LogicalSize::new(width + 1.0, height + 1.0));
            let _ = window.set_size(tauri::LogicalSize::new(width, height));
        }
        window.set_position(tauri::LogicalPosition::new(x, y)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn hide_popup(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("popup-manager") {
        w.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn show_popup(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("popup-manager") {
        w.show().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // 必須是第一個註冊的 plugin：偵測到第二個實例啟動時，把既有視窗顯示並取得焦點，
        // 而不是讓第二個實例繼續啟動（會出現兩個常駐列圖示，以及兩組輪詢器各自向雲端
        // 拉取同一台裝置的到期提醒）。
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        // 預設等級是 Trace，tao 的 TRACE 訊息會洗版，[scheduler] 之類的訊息很難找
        .plugin(
            tauri_plugin_log::Builder::default()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .manage(session::SessionState::default())
        .setup(|app| {
            let app_handle = app.handle().clone();

            if let Some(w) = app_handle.get_webview_window("main") {
                w.show()?;
                w.set_focus()?;
            }

            tray::setup_tray(&app_handle)?;
            app.manage(popup_manager::PopupManagerState {
                pending: Mutex::new(Vec::new()),
            });
            // 以前是內附的本機後端啟動時順便建立 app data 目錄；現在要自己建，不然旗標檔與
            // local.db 寫不進去（旗標檔寫不進去會每次啟動都重新啟用開機自動啟動）
            let data_dir = app_handle.path().app_data_dir().expect("no app data dir");
            let _ = std::fs::create_dir_all(&data_dir);

            // 本機模式的資料庫；第一次啟動時順便匯入舊版 sidecar 的 remindme.db。
            // 開不起來只記 log，App 照樣啟動（本機模式的 API 會回 500，雲端模式不受影響）
            let local_db = match local_store::open_for_app(&data_dir) {
                Ok(conn) => Some(local_store::LocalDb::new(conn)),
                Err(e) => {
                    log::error!("[local_store] 無法開啟 local.db：{e}");
                    None
                }
            };
            app.manage(local_store::LocalStore(Mutex::new(local_db)));

            // 雲端輪詢器只在有 session 時打 /scheduler/due；本機排程器只在沒有 session 時掃
            // local.db。前端回報模式（set_session / clear_session）之前兩個都會跳過。
            scheduler::start_polling(app_handle.clone(), api_base_url());
            local_scheduler::start(app_handle.clone());
            let init_flag = data_dir.join("autostart_init");
            // dev 版（debug build）不自動啟用：否則開發者重開機後會自動跑 target/debug 的執行檔。
            // 需要測試時仍可在顯示設定手動開關。
            if !cfg!(debug_assertions) && !init_flag.exists() {
                if app_handle.autolaunch().enable().is_ok() {
                    let _ = std::fs::write(&init_flag, "");
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            session::set_session,
            session::clear_session,
            local_api::local_api,
            local_store::archive_local_data,
            get_autostart,
            set_autostart,
            get_pending_reminders,
            acknowledge_reminder,
            list_monitors,
            resize_popup,
            hide_popup,
            show_popup,
        ])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    window.hide().unwrap();
                    api.prevent_close();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, _event| {
            // macOS：主視窗按關閉只是隱藏（見上面的 CloseRequested），之後使用者點 Dock 圖示
            // 會收到 Reopen；不處理的話點 Dock 什麼都不會發生，只能從選單列圖示叫回主視窗。
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                if let Some(w) = _app.get_webview_window("main") {
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }
        });
}
