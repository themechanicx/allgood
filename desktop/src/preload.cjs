'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('RelayNative', {
  isNativeApp: () => true,
  getFcmToken: () => '',
  consumePendingShare: () => '',
  startBackgroundConnection: (streamToken) => {
    ipcRenderer.send('relay:start-bg', String(streamToken || ''));
  },
  stopBackgroundConnection: () => {
    ipcRenderer.send('relay:stop-bg');
  },
  isBackgroundConnected: () => Boolean(ipcRenderer.sendSync('relay:is-bg-connected')),
  getNativeDiagnostics: () => String(ipcRenderer.sendSync('relay:get-diagnostics') || '{}'),
  openCallPermissionSettings: () => {
    ipcRenderer.send('relay:open-notification-settings');
  },
  triggerTestIncomingCall: () => {
    ipcRenderer.send('relay:test-call', 0);
  },
  triggerDelayedTestCall: (delayMs) => {
    ipcRenderer.send('relay:test-call', Number(delayMs) || 0);
  },
  dismissIncomingCall: (callId) => {
    ipcRenderer.send('relay:dismiss-call', String(callId || ''));
  },
  showIncomingCall: (payload) => {
    ipcRenderer.send('relay:show-incoming-call', payload || {});
  },
  startGoogleSignIn: (mode) => {
    ipcRenderer.send('relay:start-google-signin', mode === 'merge' ? 'merge' : 'login');
  },
  consumePendingGoogleAuth: () => String(ipcRenderer.sendSync('relay:consume-google-auth') || ''),
  getAppVersion: () => String(ipcRenderer.sendSync('relay:get-app-version') || ''),
  getUpdateState: () => String(ipcRenderer.sendSync('relay:get-update-state') || '{}'),
  checkForUpdates: () => {
    ipcRenderer.send('relay:check-updates');
  },
  installUpdate: () => {
    ipcRenderer.send('relay:install-update');
  },
  isSpeechRecognitionAvailable: () => Boolean(ipcRenderer.sendSync('relay:speech-available')),
  startSpeechRecognition: (bcp47Lang) => {
    ipcRenderer.send('relay:speech-start', String(bcp47Lang || 'en-US'));
  },
  stopSpeechRecognition: () => {
    ipcRenderer.send('relay:speech-stop');
  },
});
