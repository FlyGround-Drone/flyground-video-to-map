import { useTranslations } from "next-intl";
import Link from "next/link";
export function Brand() {
  const tr = useTranslations();
  return (
    <Link className="brand" href="/" aria-label={tr("flygroundHome")}>
      <svg aria-hidden="true" width="38" height="32" viewBox="0 0 42 32" fill="currentColor">
        <path d="M1 4h39l-6 7H13l5 6H12zM17 15h15l-6 7h-3l-2 7-5-7 5-1z" fillRule="evenodd" />
      </svg>
      <span>
        {tr("flyground")}<span className="brand-dot">.</span>
      </span>
    </Link>
  );
}
