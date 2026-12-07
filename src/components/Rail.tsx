import { SPACES, type Space } from "../lib/spaces";
import Icon from "./Icon";

export default function Rail({
  space,
  badges,
  dots = {},
  onSpace,
}: {
  space: Space;
  badges: Partial<Record<Space, number>>;
  /** A small dot for news without a count, such as an available update. */
  dots?: Partial<Record<Space, boolean>>;
  onSpace: (s: Space) => void;
}) {
  return (
    <nav aria-label="Espaços" className="rail">
      <button type="button" className="rail-logo" onClick={() => onSpace("agora")} aria-label="Faxina, ir para Agora">
        <span aria-hidden="true" />
      </button>
      {SPACES.map((s) => (
        <button
          key={s.id}
          type="button"
          className="rail-item"
          aria-current={space === s.id ? "page" : undefined}
          onClick={() => onSpace(s.id)}
        >
          <Icon name={s.icon} size={22} />
          <span>{s.label}</span>
          {badges[s.id] ? (
            <span className="rail-badge">{badges[s.id]}</span>
          ) : (
            dots[s.id] && <span className="rail-dot" title="Nova versão disponível" />
          )}
        </button>
      ))}
    </nav>
  );
}
