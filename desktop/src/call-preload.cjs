'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('RelayCallPopup', {
  onCallData: (cb) => {
    if (typeof cb !== 'function') return;
    ipcRenderer.removeAllListeners('call:data');
    ipcRenderer.on('call:data', (_event, payload) => cb(payload));
  },
  answer: (callId, convId) => {
    ipcRenderer.send('call:answer', {
      callId: String(callId || ''),
      convId: String(convId || ''),
    });
  },
  decline: (callId, userId, rejectToken) => {
    ipcRenderer.send('call:decline', {
      callId: String(callId || ''),
      userId: String(userId || ''),
      rejectToken: String(rejectToken || ''),
    });
  },
});
