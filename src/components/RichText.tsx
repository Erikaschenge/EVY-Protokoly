import type { ReactNode } from 'react';

/** Tučné písmo zapísané ako **text**. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? <b key={i}>{part.slice(2, -2)}</b> : <span key={i}>{part}</span>,
  );
}

/**
 * Jednoduchý formátovaný text: riadky začínajúce „- “ alebo „• “ sú odrážky, prázdny riadok oddeľuje
 * odseky, **text** je tučne.
 */
export function RichText({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: ReactNode[] = [];
  let bullets: string[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) {
      out.push(<p key={`p${out.length}`}>{inline(para.join(' '))}</p>);
      para = [];
    }
    if (bullets.length) {
      out.push(
        <ul key={`u${out.length}`}>
          {bullets.map((b, i) => (
            <li key={i}>{inline(b)}</li>
          ))}
        </ul>,
      );
      bullets = [];
    }
  };
  for (const raw of lines) {
    const line = raw.trim();
    const bullet = /^[-•]\s+(.*)$/.exec(line);
    if (bullet) {
      if (para.length) flush();
      bullets.push(bullet[1]);
    } else if (!line) flush();
    else {
      if (bullets.length) flush();
      para.push(line);
    }
  }
  flush();
  return <div className="richText">{out}</div>;
}

export function InfoBlock({ title, text }: { title?: string; text?: string }) {
  return (
    <div className="infoBlock" role="note">
      {title && <b className="infoTitle">{title}</b>}
      {text && <RichText text={text} />}
    </div>
  );
}
