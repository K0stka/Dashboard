import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Counter from './react-bits/Counter.jsx';

const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
const dateFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

function Clock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer;
    function tick() {
      const current = new Date();
      setNow(current);
      timer = setTimeout(tick, 1000 - current.getMilliseconds());
    }
    tick();
    return () => clearTimeout(timer);
  }, []);

  const locale = timeFormat.resolvedOptions().locale;
  const parts = timeFormat.formatToParts(now);
  return (
    <>
      <time dateTime={now.toISOString()}>
        <span className="sr-only">{timeFormat.format(now)}</span>
        <span className="clock-digits" aria-hidden="true">
          {parts.map(({ type, value }, index) => type === 'second'
            ? <Counter key={index} value={now.getSeconds()} locale={locale}
                minDigits={2} duration={0.28} bounce={0} stagger={0}
                motionBlur={false} intro={false} fade={0.12} fontSize="1em" />
            : <span key={index}>{value}</span>
          )}
        </span>
      </time>
      <span className="clock-date">{dateFormat.format(now)}</span>
    </>
  );
}

createRoot(document.querySelector('.clock')).render(<Clock />);
