// unit-dom のテストの準備。Vitest の globals を使わないので、Testing Library の自動の後片付けが
// 働かない。テストごとに描画した部品を外す
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
});
