import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { checkFullDiskAccessPermission } from 'tauri-plugin-macos-permissions-api';
import { isMacPlatform } from '../utils/platform';

export type FullDiskAccessStatus = 'granted' | 'denied';

type UseFullDiskAccessPermissionResult = {
  status: FullDiskAccessStatus;
  isChecking: boolean;
  requestPermission: () => Promise<void>;
  // 用户从系统设置回来时手动再查一次；遮罩打开期间也会自动轮询
  recheck: () => Promise<void>;
};

// Centralise macOS Full Disk Access state so App.tsx stays focused on UI concerns.
export function useFullDiskAccessPermission(): UseFullDiskAccessPermissionResult {
  const [status, setStatus] = useState<FullDiskAccessStatus>('granted');
  const [isChecking, setIsChecking] = useState(isMacPlatform());
  const hasLoggedPermissionStatusRef = useRef(false);

  const refreshStatus = useCallback(async () => {
    if (!isMacPlatform()) {
      setStatus('granted');
      setIsChecking(false);
      return;
    }
    setIsChecking(true);
    try {
      const authorized = await checkFullDiskAccessPermission();
      if (!hasLoggedPermissionStatusRef.current) {
        console.log('Full Disk Access granted:', authorized);
        hasLoggedPermissionStatusRef.current = true;
      }
      setStatus(authorized ? 'granted' : 'denied');
    } catch (error) {
      console.error('Failed to check full disk access permission', error);
      setStatus('denied');
    } finally {
      setIsChecking(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  // 没授权时每 1.5 秒自动查一次：用户在系统设置里拨开开关，这里就能自己继续，
  // 不用再回来点按钮。
  useEffect(() => {
    if (!isMacPlatform() || status !== 'denied') {
      return;
    }
    const timer = window.setInterval(() => {
      void checkFullDiskAccessPermission()
        .then((authorized) => {
          if (authorized) {
            setStatus('granted');
          }
        })
        .catch(() => {
          /* 静默：轮询失败不打扰用户 */
        });
    }, 1500);
    return () => window.clearInterval(timer);
  }, [status]);

  const requestPermission = useCallback(async () => {
    // 不用插件的 requestFullDiskAccessPermission：它内部是 Command::output()，
    // 会一直等 open 退出，系统设置启动慢时界面就像卡死了。
    // 走自己的命令，顺带把主窗口层级降下来，免得盖住系统设置。
    try {
      await invoke('open_full_disk_access_settings');
    } catch (error) {
      console.error('Failed to open System Settings', error);
    }
  }, []);

  return {
    status,
    isChecking,
    requestPermission,
    recheck: refreshStatus,
  };
}
