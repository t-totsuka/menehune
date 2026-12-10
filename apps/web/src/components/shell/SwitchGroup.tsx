// 切り替えのボタンの組（モック集の mk-switch）。名前付きの group で、押されている選択肢は aria-pressed と、
// 色だけに頼らない印（✓）で示す。言語とテーマの切り替えが使う
import type { ReactNode } from 'react';
import styles from './SwitchGroup.module.css';

export interface SwitchOption<T extends string> {
  value: T;
  label: string;
  /** 言語の切り替えでは、その言語の名前を、その言語として読ませる */
  lang?: string;
}

export function SwitchGroup<T extends string>({
  label,
  options,
  selected,
  onChoose,
  children,
}: {
  label: string;
  options: readonly SwitchOption<T>[];
  selected: T;
  onChoose: (value: T) => void;
  /** 組の後ろに置くもの（例：保存できない旨の案内） */
  children?: ReactNode;
}) {
  return (
    <div className={styles.switch} role="group" aria-label={label}>
      <span className={styles.label} aria-hidden="true">
        {label}
      </span>
      {options.map((option) => (
        <button key={option.value} type="button" lang={option.lang} aria-pressed={option.value === selected} onClick={() => onChoose(option.value)}>
          {option.label}
        </button>
      ))}
      {children}
    </div>
  );
}
