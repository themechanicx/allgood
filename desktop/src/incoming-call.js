(function () {
  var currentCall = {
    callId: '',
    callerName: 'allgood? Caller',
    kind: 'audio',
    convId: '',
    userId: '',
    rejectToken: '',
  };

  var ringtone = document.getElementById('ringtone');
  var avatarEl = document.getElementById('avatar');
  var callerNameEl = document.getElementById('caller-name');
  var subtitleEl = document.getElementById('call-subtitle');
  var kindLabelEl = document.getElementById('kind-label');
  var iconAudio = document.getElementById('icon-audio');
  var iconVideo = document.getElementById('icon-video');

  function stopRingtone() {
    try {
      ringtone.pause();
      ringtone.currentTime = 0;
    } catch (_) {}
  }

  function startRingtone() {
    try {
      ringtone.currentTime = 0;
      var p = ringtone.play();
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (_) {}
  }

  function monogram(name) {
    var clean = String(name || '').trim();
    if (!clean) return 'A';
    var parts = clean.split(/\s+/).slice(0, 2);
    return parts.map(function (part) { return part.charAt(0).toUpperCase(); }).join('');
  }

  if (window.RelayCallPopup) {
    window.RelayCallPopup.onCallData(function (data) {
      currentCall = Object.assign({}, currentCall, data || {});
      var isVideo = currentCall.kind === 'video';
      var displayName = currentCall.callerName || 'allgood? Caller';
      callerNameEl.textContent = displayName;
      avatarEl.textContent = monogram(displayName);
      kindLabelEl.textContent = isVideo ? 'Video' : 'Voice';
      subtitleEl.textContent = isVideo ? 'Incoming Video Call' : 'Incoming Voice Call';
      iconAudio.style.display = isVideo ? 'none' : 'block';
      iconVideo.style.display = isVideo ? 'block' : 'none';
      startRingtone();
    });
  }

  document.getElementById('btn-decline').addEventListener('click', function () {
    stopRingtone();
    if (window.RelayCallPopup) {
      window.RelayCallPopup.decline(
        currentCall.callId,
        currentCall.userId,
        currentCall.rejectToken,
      );
    }
  });

  document.getElementById('btn-answer').addEventListener('click', function () {
    stopRingtone();
    if (window.RelayCallPopup) {
      window.RelayCallPopup.answer(currentCall.callId, currentCall.convId);
    }
  });

  window.addEventListener('beforeunload', stopRingtone);
})();
