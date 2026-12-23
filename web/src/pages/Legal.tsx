import { useTranslation } from "react-i18next";

type LegalKind = "privacy" | "terms";

export function PrivacyPage() {
  return <LegalPage kind="privacy" />;
}

export function TermsPage() {
  return <LegalPage kind="terms" />;
}

function LegalPage({ kind }: { kind: LegalKind }) {
  const { t } = useTranslation();
  const sections = t(`legal.${kind}.sections`, { returnObjects: true }) as { title: string; body: string }[];

  return (
    <div className="page narrow legal-page">
      <header className="page-intro">
        <p className="page-kicker">{t("legal.kicker")}</p>
        <h1>{t(`legal.${kind}.title`)}</h1>
        <p className="muted">{t("legal.updated")}</p>
      </header>
      <p className="legal-intro">{t(`legal.${kind}.intro`)}</p>
      {Array.isArray(sections)
        ? sections.map((section) => (
            <section key={section.title} className="legal-section">
              <h2>{section.title}</h2>
              <p>{section.body}</p>
            </section>
          ))
        : null}
    </div>
  );
}
