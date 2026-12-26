// Plain old JavaScript: runs where check.js can't even be read.
setTimeout(function () {
  if (window.daydeckCheckStarted) return;
  var s = document.getElementById('status');
  s.className = 'status bad';
  s.textContent = 'This browser is too old for the test. Update Chrome in the Play Store, or try Firefox.';
}, 4000);
