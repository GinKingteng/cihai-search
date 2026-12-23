import React from 'react';
import type { ChangeEvent, FocusEventHandler, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

type SearchBarProps = {
  inputRef: React.Ref<HTMLInputElement>;
  placeholder: string;
  value: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onClear: () => void;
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
  onClear,
  onKeyDown,
  caseSensitive,
  onToggleCaseSensitive,
  caseSensitiveLabel,
  onFocus,
  onBlur,
  children,
}: SearchBarProps): React.JSX.Element {
  const { t } = useTranslation();
  // 说明要写清「开了以后会怎样」，而不是只说「切换匹配」
  const caseSensitiveTooltip = caseSensitive
    ? t('search.options.caseSensitiveOnHint')
    : t('search.options.caseSensitiveOffHint');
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
        {value ? (
          <button
            type="button"
            className="search-clear"
            title={t('search.clear')}
            aria-label={t('search.clear')}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onClear();
              const input = (inputRef as React.RefObject<HTMLInputElement | null>)?.current;
              if (input) input.focus();
            }}
          >
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
              <path
                d="M4 4l8 8M12 4l-8 8"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        ) : null}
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
              {caseSensitiveLabel}
            </span>
          ) : null}
          <span className="sr-only">{caseSensitiveTooltip}</span>
        </label>
        {children}
      </div>
    </div>
  );
}
