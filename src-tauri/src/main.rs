#![windows_subsystem = "windows"]

mod desktop;

use tauri::{Manager, PhysicalPosition};
use windows::Win32::Foundation::HWND;

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let win = app.get_webview_window("main").unwrap();
            // 주 모니터 위쪽 가운데
            if let Some(mon) = win.primary_monitor()? {
                let size = win.outer_size()?;
                let x = mon.position().x + (mon.size().width as i32 - size.width as i32) / 2;
                win.set_position(PhysicalPosition::new(x, mon.position().y))?;
            }
            win.show()?;
            // show() 가 창 스타일을 다시 쓰므로 그 뒤에 붙인다
            desktop::attach(HWND(win.hwnd()?.0 as _));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("tauri 실행 실패");
}
