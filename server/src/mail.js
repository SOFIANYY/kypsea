import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import nodemailer from "nodemailer";

const LOGO_PATH = join(dirname(fileURLToPath(import.meta.url)), "../../assets/logo-cream.png");

const WEB_URL = (process.env.APP_WEB_URL || "http://localhost:5173").replace(/\/$/, "");
const GREEN = "#0F3D2E";
const CREAM = "#F4EFE6";
const INK = "#1B1B1B";
const MUTED = "#6B6458";

function stayParts(iso) {
  const date = new Date(iso);
  const zone = "Europe/Paris";
  const day = new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: zone,
  }).format(date);
  const time = new Intl.DateTimeFormat("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: zone,
  }).format(date);
  return { day, time, line: `${day} · ${time}` };
}

function threadLink(conversationId) {
  return conversationId ? `${WEB_URL}/messages/${conversationId}` : WEB_URL;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function detailRow(label, value) {
  return `
    <tr>
      <td style="padding:0 0 4px;font-family:'Segoe UI',Helvetica,Arial,sans-serif;font-size:12px;line-height:16px;letter-spacing:0.06em;text-transform:uppercase;color:${MUTED};">${escapeHtml(label)}</td>
    </tr>
    <tr>
      <td style="padding:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:18px;line-height:24px;color:${INK};">${escapeHtml(value)}</td>
    </tr>`;
}

function layout({ preheader, eyebrow, title, intro, spotTitle, startsAt, endsAt, buttonLabel, href, note }) {
  const start = stayParts(startsAt);
  const end = stayParts(endsAt);
  const safeHref = escapeHtml(href);
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:${CREAM};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};">
    <tr>
      <td align="center" style="padding:28px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;overflow:hidden;">
          <tr>
            <td style="background:${GREEN};padding:22px 28px;">
              <img src="cid:kypsea-logo" width="168" alt="Kypsea" style="display:block;border:0;height:auto;">
            </td>
          </tr>
          <tr>
            <td style="padding:28px 28px 8px;">
              <p style="margin:0 0 10px;font-family:'Segoe UI',Helvetica,Arial,sans-serif;font-size:12px;line-height:16px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${GREEN};">${escapeHtml(eyebrow)}</p>
              <h1 style="margin:0 0 12px;font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:34px;font-weight:normal;color:${INK};">${escapeHtml(title)}</h1>
              <p style="margin:0 0 22px;font-family:'Segoe UI',Helvetica,Arial,sans-serif;font-size:16px;line-height:24px;color:${INK};">${escapeHtml(intro)}</p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};border-radius:14px;">
                <tr>
                  <td style="padding:18px 18px 4px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                      ${detailRow("Place", spotTitle)}
                      ${detailRow("Début", start.line)}
                      ${detailRow("Fin", end.line)}
                    </table>
                  </td>
                </tr>
              </table>
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 8px;">
                <tr>
                  <td style="border-radius:999px;background:${GREEN};">
                    <a href="${safeHref}" style="display:inline-block;padding:13px 22px;font-family:'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:18px;font-weight:700;color:${CREAM};text-decoration:none;">${escapeHtml(buttonLabel)}</a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 18px;font-family:'Segoe UI',Helvetica,Arial,sans-serif;font-size:14px;line-height:21px;color:${MUTED};">${escapeHtml(note)}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px 26px;font-family:'Segoe UI',Helvetica,Arial,sans-serif;font-size:12px;line-height:18px;color:${MUTED};">
              Kypsea met en relation les places libres et les conducteurs.<br>
              Si le bouton ne s'ouvre pas : <a href="${safeHref}" style="color:${GREEN};">${safeHref}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function plainText({ title, intro, spotTitle, startsAt, endsAt, note, href }) {
  const start = stayParts(startsAt);
  const end = stayParts(endsAt);
  return `${title}\n\n${intro}\n\nPlace : ${spotTitle}\nDébut : ${start.line}\nFin : ${end.line}\n\n${note}\n${href}\n`;
}

export async function sendMail({ to, subject, text, html }) {
  if (!to) return;
  const from = process.env.SMTP_FROM || "Kypsea <admin@kypsea.com>";
  if (!process.env.SMTP_HOST) {
    console.log(`mail (SMTP non configuré) à ${to}\n${subject}\n${text}\n`);
    return;
  }
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD || "" } : undefined,
  });
  await transport.sendMail({
    from,
    to,
    subject,
    text,
    html,
    attachments: html
      ? [{ filename: "logo-cream.png", content: readFileSync(LOGO_PATH), cid: "kypsea-logo" }]
      : undefined,
  });
}

export function mailVerifyEmail({ to, href }) {
  const title = "Confirme ton adresse";
  const intro = "Ouvre ce lien pour activer ton compte Kypsea. Si tu n'as pas créé de compte, ignore ce message.";
  const html = `<!DOCTYPE html>
<html lang="fr"><body style="margin:0;padding:28px;background:${CREAM};font-family:'Segoe UI',Helvetica,Arial,sans-serif;color:${INK};">
  <h1 style="font-family:Georgia,serif;font-weight:normal;">${escapeHtml(title)}</h1>
  <p>${escapeHtml(intro)}</p>
  <p><a href="${escapeHtml(href)}" style="color:${GREEN};">${escapeHtml(href)}</a></p>
</body></html>`;
  return sendMail({
    to,
    subject: "Confirme ton adresse Kypsea",
    text: `${title}\n\n${intro}\n${href}\n`,
    html,
  }).catch((err) => console.error("mail verify", err.message));
}

export function mailAccountExists({ to }) {
  const title = "Tu as déjà un compte";
  const intro = "Quelqu'un a essayé de créer un compte Kypsea avec cette adresse. Connecte-toi. Si ce n'est pas toi, ignore ce message.";
  const href = `${WEB_URL}/login`;
  const html = `<!DOCTYPE html>
<html lang="fr"><body style="margin:0;padding:28px;background:${CREAM};font-family:'Segoe UI',Helvetica,Arial,sans-serif;color:${INK};">
  <h1 style="font-family:Georgia,serif;font-weight:normal;">${escapeHtml(title)}</h1>
  <p>${escapeHtml(intro)}</p>
  <p><a href="${escapeHtml(href)}" style="color:${GREEN};">${escapeHtml(href)}</a></p>
</body></html>`;
  return sendMail({
    to,
    subject: "Ton compte Kypsea existe déjà",
    text: `${title}\n\n${intro}\n${href}\n`,
    html,
  }).catch((err) => console.error("mail account exists", err.message));
}

export function mailRentalRequested({ to, renterName, spotTitle, startsAt, endsAt, conversationId }) {
  const href = threadLink(conversationId);
  const title = `${renterName} veut louer ta place`;
  const intro = "Rien n'est encore payé. Tu acceptes ou tu refuses dans la discussion.";
  const note = "La place reste visible pour les autres tant que tu n'as pas accepté.";
  const content = {
    preheader: `${renterName} demande « ${spotTitle} ».`,
    eyebrow: "Nouvelle demande",
    title,
    intro,
    spotTitle,
    startsAt,
    endsAt,
    buttonLabel: "Voir la demande",
    href,
    note,
  };
  return sendMail({
    to,
    subject: `Nouvelle demande — ${spotTitle}`,
    text: plainText({ title, intro, spotTitle, startsAt, endsAt, note, href }),
    html: layout(content),
  }).catch((err) => console.error("mail request", err.message));
}

export function mailRentalAnswered({ to, accepted, ownerName, spotTitle, startsAt, endsAt, conversationId }) {
  const href = threadLink(conversationId);
  const title = accepted ? `${ownerName} a accepté` : `${ownerName} a refusé`;
  const intro = accepted
    ? "Le paiement confirme la place. Tu as une heure, ensuite elle redevient disponible."
    : "La place n'est pas réservée. Tu peux en chercher une autre, ou écrire dans la discussion.";
  const note = accepted
    ? "Ouvre la discussion pour payer."
    : "Aucune somme n'a été prise.";
  const content = {
    preheader: accepted ? `Paie « ${spotTitle} » dans l'heure.` : `« ${spotTitle} » n'est pas réservée.`,
    eyebrow: accepted ? "Demande acceptée" : "Demande refusée",
    title,
    intro,
    spotTitle,
    startsAt,
    endsAt,
    buttonLabel: accepted ? "Payer la place" : "Ouvrir la discussion",
    href,
    note,
  };
  return sendMail({
    to,
    subject: accepted ? `Demande acceptée — ${spotTitle}` : `Demande refusée — ${spotTitle}`,
    text: plainText({ title, intro, spotTitle, startsAt, endsAt, note, href }),
    html: layout(content),
  }).catch((err) => console.error("mail answer", err.message));
}
