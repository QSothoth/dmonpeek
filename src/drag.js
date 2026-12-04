// The stored fractions keep the launcher reachable when the viewport changes.
export function makeMovable(host, button) {
  let position;
  let gesture;
  let moved = false;
  let pending = 0;
  const key = "dmonpeek-launcher-position";
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    if (Array.isArray(saved) && saved.length === 2 &&
        saved.every(n => Number.isFinite(n) && n >= 0 && n <= 1)) position = saved;
  } catch { /* Storage can be disabled by browser settings. */ }
  const range = () => [Math.max(1, innerWidth - 60), Math.max(1, innerHeight - 60)];
  function paint() {
    pending = 0;
    if (!position) return;
    const [w, h] = range();
    host.style.inset = "8px auto auto 8px";
    host.style.transform = `translate3d(${Math.round(position[0] * w)}px,${Math.round(position[1] * h)}px,0)`;
  }
  function move(event) {
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (!moved && Math.hypot(dx, dy) < 6) return;
    moved = true;
    const [w, h] = range();
    const clamp = n => Math.max(0, Math.min(1, n));
    position = [clamp((gesture.left + dx - 8) / w), clamp((gesture.top + dy - 8) / h)];
    if (!pending) pending = requestAnimationFrame(paint);
  }
  button.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    const rect = host.getBoundingClientRect();
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top };
    moved = false;
    button.setPointerCapture(event.pointerId);
  });
  button.addEventListener("pointermove", move);
  button.addEventListener("pointerup", event => {
    move(event);
    if (gesture?.id !== event.pointerId) return;
    if (moved) {
      try { sessionStorage.setItem(key, JSON.stringify(position)); } catch {}
    }
    gesture = undefined;
  });
  button.addEventListener("lostpointercapture", () => { gesture = undefined; });
  button.addEventListener("click", event => {
    if (moved && event.detail) event.stopImmediatePropagation();
    moved = false;
  }, true);
  window.addEventListener("resize", paint);
  paint();
}
