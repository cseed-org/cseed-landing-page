import { greeting } from './greeting.js';

// Sends one sign-up email. The Worker never tells the browser how this went, and logs
// fixed messages only: Resend's replies can repeat the address.
const CONFIRM_URL = 'https://cseed.co/join/confirm/#';
const EVENTS_URL = 'https://luma.com/uwcseed';
const QUESTIONS = "Questions? Write to us at questions@cseed.co. We're happy to help.";

const escapeHtml = (text) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const p = (html, style = 'font-size:16px;line-height:24px;color:#000000') =>
  `<p style="margin:0 0 16px;font-family:Arial,sans-serif;${style}">${html}</p>`;
const small = (html) => p(html, 'font-size:14px;line-height:21px;color:#3d3d3d');

// Tables and inline styles because Outlook ignores most other layout; the [if mso] table
// is there because it also ignores max-width. The button is yellow on black, not black on
// yellow: dark modes that recolour text turn that into white on yellow.
const frame = ({
  subject,
  preheader,
  heading,
  hello,
  intro,
  button,
  url,
  outro,
}) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light only">
<title>${subject}</title>
</head>
<body style="margin:0;padding:0;background-color:#e4e3e1">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#e4e3e1">
<tr><td align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">
<tr><td align="left" style="padding:0 24px 16px;font-family:Arial,sans-serif;font-size:24px;line-height:32px;font-weight:bold;color:#000000">cseed</td></tr>
<tr><td align="left" bgcolor="#ffffff" style="padding:32px 24px 16px;border-radius:12px">
<h1 style="margin:0 0 24px;font-family:Arial,sans-serif;font-size:28px;line-height:34px;color:#000000">${heading}</h1>
${[escapeHtml(hello), ...intro].map((line) => p(line)).join('\n')}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px">
<tr><td bgcolor="#000000" style="border:2px solid #f5d140;border-radius:8px;mso-padding-alt:14px 28px"><a href="${url}" style="display:inline-block;padding:14px 28px;font-family:Arial,sans-serif;font-size:16px;line-height:24px;font-weight:bold;color:#f5d140;text-decoration:none">${button}</a></td></tr>
</table>
${[...outro, p(QUESTIONS), p('See you soon,<br>the cseed team')].join('\n')}
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;

const plain = ({ heading, hello, intro, button, url, outro }) =>
  [
    ...['cseed', heading, hello, ...intro, `${button}:\n${url}`, ...outro],
    ...[QUESTIONS, 'See you soon,\nthe cseed team'],
  ].join('\n\n');

// The only submitted text in either email is the new person's name, in the greeting: the submitter
// may have entered someone else's address. Members are greeted by the name on their own record.
function confirmEmail(token, hello) {
  const thanks = "Thank you for signing up for cseed. We're so happy you want to build with us.";
  const expiry =
    'The link works once and lasts 24 hours. If you asked for more than one email, use the newest.';
  const ignore = "Didn't sign up? No worries, you can ignore this email and nothing will happen.";
  const step = (action) =>
    `There's just one step left: ${action} below to confirm this is your email address.`;
  const email = {
    subject: '[cseed] Membership confirmation',
    preheader: 'Just one step left: confirm your email address.',
    heading: "you're almost in!",
    button: 'confirm my membership',
    url: CONFIRM_URL + token,
    hello,
  };
  const paste = `Button not working? Paste this link into your browser:<br><span style="word-break:break-all">${email.url}</span>`;
  return {
    subject: email.subject,
    text: plain({ ...email, intro: [thanks, step('open the link')], outro: [expiry, ignore] }),
    html: frame({
      ...email,
      intro: [thanks, step('press the button')],
      outro: [small(expiry), small(paste), p(ignore)],
    }),
  };
}

function alreadyMemberEmail(hello) {
  const ignore = "Wasn't you? No worries, nothing about your membership has changed.";
  const email = {
    subject: '[cseed] Membership already active',
    preheader: "Good news: there's nothing left to do.",
    heading: "you're already one of us!",
    intro: [
      "Thank you for signing up again. Good news: this address already belongs to a cseed member, so there's nothing left to do.",
      "We'd love to see you at our next event.",
    ],
    button: "see what's coming up",
    url: EVENTS_URL,
    hello,
  };
  return {
    subject: email.subject,
    text: plain({ ...email, outro: [ignore] }),
    html: frame({ ...email, outro: [p(ignore)] }),
  };
}

// Resolves to 'rejected' only when Resend definitely sent nothing.
export async function sendSignupEmail(env, to, token, person) {
  const hello = greeting(person);
  let response;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        // Resend answers 403 without one, and Workers don't add one.
        'User-Agent': 'cseed-membership-api',
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: [to],
        ...(token ? confirmEmail(token, hello) : alreadyMemberEmail(hello)),
      }),
      signal: AbortSignal.timeout(8000),
      redirect: 'manual',
    });
  } catch {
    console.error('signup_email_failed: Resend unreachable or timed out');
    return 'unknown';
  }
  if (response.ok) return 'sent';
  if (response.status === 429) {
    console.error('signup_email_limited: Resend rate limit, or daily or monthly quota, reached');
    return 'rejected';
  }
  if (response.status >= 400 && response.status < 500) {
    console.error(
      'signup_email_rejected: check RESEND_API_KEY and that the EMAIL_FROM domain is verified',
    );
    return 'rejected';
  }
  console.error('signup_email_failed: Resend returned an error');
  return 'unknown';
}
