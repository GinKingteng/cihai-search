import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StateDisplay } from '../StateDisplay';

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, options?: { query?: string }) => {
      switch (key) {
        case 'stateDisplay.loading':
          return 'Loading...';
        case 'stateDisplay.error':
          return 'Something went wrong';
        case 'stateDisplay.emptyTitle':
          return options?.query ? `No results for "${options.query}"` : 'No recent results';
        case 'stateDisplay.emptyMessage':
          return 'Try adjusting your filters.';
        case 'stateDisplay.clearFilters':
          return '清空筛选条件';
        default:
          return key;
      }
    },
  }),
}));

describe('StateDisplay', () => {
  it('shows a spinner when in loading state', () => {
    const { container } = render(<StateDisplay state="loading" />);
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(container.querySelector('.spinner')).not.toBeNull();
  });

  it('renders the error message from props', () => {
    render(<StateDisplay state="error" message="Disk scan failed" />);
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByText('Disk scan failed')).toBeInTheDocument();
  });

  it('shows the empty-state copy with the current query', () => {
    render(<StateDisplay state="empty" query="report" />);
    expect(screen.getByText('No results for "report"')).toBeInTheDocument();
    expect(screen.getByText('Try adjusting your filters.')).toBeInTheDocument();
  });

  it('空结果且有筛选时，给出「清空筛选条件」入口', () => {
    const onClear = vi.fn();
    render(
      <StateDisplay
        state="empty"
        hasTypeFilters
        onClearTypeFilters={onClear}
        message="当前按 2 个后缀在筛：docx pdf"
      />,
    );

    expect(screen.getByText('当前按 2 个后缀在筛：docx pdf')).toBeInTheDocument();
    const action = screen.getByRole('button', { name: '清空筛选条件' });
    action.click();
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('没有类型筛选时不给清空按钮', () => {
    render(<StateDisplay state="empty" hasTypeFilters={false} />);
    expect(screen.queryByRole('button', { name: '清空筛选条件' })).toBeNull();
  });
});
