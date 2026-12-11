// テスト用に例外を投げるページ（4.7、5.2 の E2E）。描画中のエラーのページが共通レイアウトの中に出ることを
// 確かめる。開発のサーバでだけ動き、本番では見つからないページにする
import { notFound } from 'next/navigation';

export default function ThrowForTest(): never {
  if (process.env.NODE_ENV === 'production') notFound();
  throw new Error('test-only: thrown on purpose to show the error page');
}
