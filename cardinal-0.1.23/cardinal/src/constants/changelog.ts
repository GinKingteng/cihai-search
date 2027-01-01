// 版本更新日志：每次发布在最前面加一条，设置里按时间倒序显示，历史条目保留不动。
// 条目文字在 i18n 的 `changelog` 数组里，按 CHANGELOG 的顺序一一对应（中英文均需补齐）。
export type ChangelogEntry = {
  version: string;
  date: string;
  time: string;
};

export const CHANGELOG: ChangelogEntry[] = [
  { version: '1.0.9', date: '2027-01-01', time: '12:53' },
  { version: '1.0.8', date: '2027-01-01', time: '01:30' },
  { version: '1.0.7', date: '2026-12-26', time: '00:30' },
  { version: '1.0.6', date: '2026-12-25', time: '01:15' },
  { version: '1.0.5', date: '2026-12-23', time: '21:26' },
  { version: '1.0.4', date: '2026-12-23', time: '21:10' },
  { version: '1.0.3', date: '2026-12-23', time: '18:20' },
  { version: '0.1.0-beta.13', date: '2026-12-21', time: '09:00' },
  { version: '0.1.0-beta.11', date: '2026-12-19', time: '09:00' },
  { version: '0.1.0-beta.10', date: '2026-12-19', time: '12:00' },
  { version: '0.1.0-beta.9', date: '2026-12-16', time: '10:00' },
  { version: '0.1.0-beta.7', date: '2026-12-10', time: '23:40' },
  { version: '0.1.0-beta.5', date: '2026-12-07', time: '10:56' },
  { version: '0.1.0-beta.4', date: '2026-12-04', time: '11:45' },
  { version: '0.1.0-beta.3', date: '2026-12-04', time: '11:30' },
  { version: '0.1.0-beta.2', date: '2026-12-03', time: '20:30' },
  { version: '0.1.0-beta.2', date: '2026-12-03', time: '18:06' },
  { version: '0.1.0-beta.2', date: '2026-12-03', time: '17:40' },
  { version: '0.1.0-beta.1', date: '2026-12-03', time: '17:29' },
  { version: '0.1.0-beta.1', date: '2026-12-03', time: '17:20' },
  { version: '0.1.0-beta.1', date: '2026-12-03', time: '16:53' },
  { version: '0.1.0-beta.1', date: '2026-12-03', time: '16:46' },
  { version: '0.1.0-beta.1', date: '2026-12-03', time: '16:24' },
  { version: '0.1.0-beta.1', date: '2026-12-03', time: '16:13' },
  { version: '0.1.0-beta.1', date: '2026-12-03', time: '15:47' },
  { version: '0.1.0-beta.1', date: '2026-12-03', time: '15:30' },
  { version: '0.1.0-beta.1', date: '2026-12-03', time: '15:24' },
  { version: '0.1.0-beta.1', date: '2026-12-03', time: '15:12' },
  { version: '0.1.0-beta.1', date: '2026-12-03', time: '14:50' },
  { version: '0.1.0-beta.1', date: '2026-12-03', time: '13:40' },
];
