import "./clock.jsx";
import { createRoot } from 'react-dom/client';
import Waves from './react-bits/Waves.jsx';

const background = document.getElementById('dashboard-background');
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
let root;

function updateBackground() {
  if (motion.matches) {
    root?.unmount();
    root = undefined;
  } else if (!root) {
    root = createRoot(background);
    root.render(
      <Waves
        lineColor="#53608e"
        accentColor="#8094d9"
        spacing={20}
        lineWidth={1}
        rotation={-16}
        amplitude={34}
        speed={0.55}
        mouseRadius={160}
        mouseStrength={0.55}
        clickRipple={false}
        intro={false}
        opacity={0.30}
        dpr={1}
      />
    );
  }
}

updateBackground();
motion.addEventListener('change', updateBackground);
