const install = document.getElementById('install');
const skip = document.getElementById('skip');
const progress = document.getElementById('progress');
install.onclick = () => window.startup.install();
skip.onclick = () => window.startup.skip();
window.startup.onStatus(({ text, offer, percent }) => {
  document.getElementById('status').textContent = text;
  install.hidden = skip.hidden = !offer;
  progress.hidden = percent === undefined;
  if (!progress.hidden) progress.value = percent;
});
