import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SearchBar } from '../SearchBar';
import '../../i18n/config';

function renderSearchBar(value: string, onClear = vi.fn()) {
  const inputRef = createRef<HTMLInputElement>();
  render(
    <SearchBar
      inputRef={inputRef}
      placeholder="搜索"
      value={value}
      onChange={vi.fn()}
      onClear={onClear}
      onKeyDown={vi.fn()}
      caseSensitive={false}
      onToggleCaseSensitive={vi.fn()}
      caseSensitiveLabel="区分大小写"
      onFocus={vi.fn()}
      onBlur={vi.fn()}
    />,
  );
  return { inputRef, onClear };
}

describe('SearchBar（搜索框清空按钮）', () => {
  it('没有输入内容时不显示清空按钮', () => {
    renderSearchBar('');
    expect(screen.queryByRole('button', { name: '清空输入' })).toBeNull();
  });

  it('有输入内容时显示清空按钮，点击触发清空并把焦点还给输入框', () => {
    const { inputRef, onClear } = renderSearchBar('报价');
    const clearButton = screen.getByRole('button', { name: '清空输入' });

    fireEvent.click(clearButton);

    expect(onClear).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(inputRef.current);
  });
});
