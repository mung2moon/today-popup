//! 창을 바탕화면(Progman)의 자식 창으로 붙인다.
//!
//! 바탕화면의 일부가 되므로 다른 창이 덮으면 가려지고, 최소화하거나 Win+D 로
//! 바탕화면을 보면 같이 보인다. 아이콘 층(SHELLDLL_DefView)보다 위에 두어 마우스를 받는다.
//! 자식 창이라 작업표시줄·Alt+Tab 에도 나오지 않는다.
//!
//! "항상 맨 아래 창 + Win+D 때 topmost" 방식은 Win11(26200)에서 Win+D 뒤에 보이지 않아 버렸다.
use windows::core::w;
use windows::Win32::Foundation::{HWND, POINT};
use windows::Win32::Graphics::Gdi::ScreenToClient;
use windows::Win32::UI::WindowsAndMessaging::*;

pub fn attach(hwnd: HWND) {
    unsafe {
        let Ok(progman) = FindWindowW(w!("Progman"), None) else { return };
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        SetWindowLongPtrW(hwnd, GWL_STYLE, (style & !(WS_POPUP.0 as isize)) | WS_CHILD.0 as isize);
        let _ = SetParent(hwnd, Some(progman));
        let _ = SetWindowPos(hwnd, Some(HWND_TOP), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
    }
}

/// 화면 좌표(물리 픽셀)로 창 위치·크기를 정한다. 자식 창이라 부모 기준 좌표로 바꿔 넣는다.
pub fn place(hwnd: HWND, x: i32, y: i32, w: i32, h: i32) {
    unsafe {
        let mut pt = POINT { x, y };
        if let Ok(parent) = GetParent(hwnd) {
            let _ = ScreenToClient(parent, &mut pt);
        }
        let _ = SetWindowPos(hwnd, Some(HWND_TOP), pt.x, pt.y, w, h, SWP_NOACTIVATE);
    }
}
