// 会員と設定の機能の入口（design.md の File Structure Plan）。後続の spec の会員向けの画面が使う部品と、
// その props の型だけを書き出す（080 の位置の欄が使う精度の選択を含む）。ほかの部品はこの機能の中でだけ使う
export { LoginRequiredNotice, type LoginRequiredNoticeProps } from './LoginRequiredNotice';
export { PrecisionPicker, type PrecisionPickerProps } from './PrecisionPicker';
