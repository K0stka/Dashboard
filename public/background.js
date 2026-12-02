(() => {
  const background = document.getElementById('dashboard-background');
  if (!background) return;

  const canHighlight = window.matchMedia('(any-pointer: fine) and (prefers-reduced-motion: no-preference)');
  let frame = null;
  let x;
  let y;

  function clearHighlight() {
    if (frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
    background.classList.remove('is-lit');
  }

  window.addEventListener('pointermove', (event) => {
    if (!canHighlight.matches) return;
    if (event.pointerType !== 'mouse') {
      clearHighlight();
      return;
    }

    x = event.clientX;
    y = event.clientY;
    if (frame !== null) return;

    frame = requestAnimationFrame(() => {
      frame = null;
      background.style.setProperty('--pointer-x', `${x}px`);
      background.style.setProperty('--pointer-y', `${y}px`);
      background.classList.add('is-lit');
    });
  }, { passive: true });

  window.addEventListener('pointerout', (event) => {
    if (event.pointerType === 'mouse' && event.relatedTarget === null) clearHighlight();
  }, { passive: true });

  window.addEventListener('blur', clearHighlight);
  canHighlight.addEventListener('change', clearHighlight);
})();
