//! 창을 바탕화면(Progman)의 자식 창으로 붙인다.
//!
//! 바탕화면의 일부가 되므로 다른 창이 덮으면 가려지고, 최소화하거나 Win+D 로
//! 바탕화면을 보면 같이 보인다. 아이콘 층(SHELLDLL_DefView)보다 위에 두어 마우스를 받는다.
//! 자식 창이라 작업표시줄·Alt+Tab 에도 나오지 않는다.
//!
//! "항상 맨 아래 창 + Win+D 때 topmost" 방식은 Win11(26200)에서 Win+D 뒤에 보이지 않아 버렸다.
use windows::core::w;
use windows::Win32::Foundation::HWND;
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
