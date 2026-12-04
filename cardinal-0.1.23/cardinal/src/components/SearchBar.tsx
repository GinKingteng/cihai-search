import React from 'react';
import type { ChangeEvent, FocusEventHandler, ReactNode } from 'react';

type SearchBarProps = {
  inputRef: React.Ref<HTMLInputElement>;
  placeholder: string;
  value: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  caseSensitive: boolean;
  onToggleCaseSensitive: (event: ChangeEvent<HTMLInputElement>) => void;
  caseSensitiveLabel: string;
  onFocus: FocusEventHandler<HTMLInputElement>;
  onBlur: FocusEventHandler<HTMLInputElement>;
  children?: ReactNode;
};

export function SearchBar({
  inputRef,
  placeholder,
  value,
  onChange,
  onKeyDown,
  caseSensitive,
  onToggleCaseSensitive,
  caseSensitiveLabel,
  onFocus,
  onBlur,
  children,
}: SearchBarProps): React.JSX.Element {
  // 说明要写清「开了以后会怎样」，而不是只说「切换匹配」
  const caseSensitiveTooltip = caseSensitive
    ? '区分大小写已开启：A 与 a 视为不同文件'
    : '区分大小写：开启后 A 与 a 视为不同文件';
  return (
    <div className="search-container">
      <div className="search-bar">
        <span className="search-glyph" aria-hidden="true">
          <svg viewBox="0 0 20 20" width="18" height="18" fill="none">
            <circle cx="8.6" cy="8.6" r="5.4" stroke="currentColor" strokeWidth="1.7" />
            <path
              d="M12.8 12.8L16.4 16.4"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
            />
          </svg>
        </span>
        <input
          id="search-input"
          ref={inputRef}
          value={value}
          onChange={onChange}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          spellCheck={false}
          autoCorrect="off"
          autoComplete="off"
          autoCapitalize="off"
          onFocus={onFocus}
          onBlur={onBlur}
        />
        <label className={`search-option${caseSensitive ? ' is-on' : ''}`} title={caseSensitiveTooltip}>
          <input
            type="checkbox"
            checked={caseSensitive}
            onChange={onToggleCaseSensitive}
            aria-label={caseSensitiveTooltip}
            aria-describedby={undefined}
          />
          <span className="search-option__display" aria-hidden="true">
            Aa
          </span>
          {caseSensitive ? (
            <span className="search-option__text" aria-hidden="true">
              区分大小写
            </span>
          ) : null}
          <span className="sr-only">{caseSensitiveTooltip}</span>
        </label>
        {children}
      </div>
    </div>
  );
}
