// Next.js の設定（design.md の「通信の経路」）。ブラウザからの /api/* を API に転送し、
// 同じ origin に見せる。共有のパッケージ（exports で src/*.ts を直接公開）は、Turbopack が
// ワークスペースのパッケージとして自動で変換するので、transpilePackages は要らない
import type { NextConfig } from 'next';
import { loadWebEnv } from './src/env';

const nextConfig: NextConfig = {
  // next dev が AGENTS.md を生成・追記しないようにする（リポジトリの取り決めは .kiro/steering にある）
  agentRules: false,
  experimental: { agentUpgrade: false },
  // E2E（Compose のプロファイル e2e）のブラウザは http://web:3000 で開く。開発サーバは、ほかのホストからの
  // 開発用の資源（HMR の WebSocket など）を既定で拒むので、Compose の中の名前 web を許す（5.1）
  allowedDevOrigins: ['web'],
  async rewrites() {
    // 環境変数は、サーバの起動時（rewrites を読むとき）に 1 度だけ検証する (1.5)。
    // next typegen も rewrites を読むので、typecheck のスクリプトは仮の URL を渡す
    const env = loadWebEnv();
    return [{ source: '/api/:path*', destination: `${env.API_INTERNAL_URL}/api/:path*` }];
  },
};

export default nextConfig;
