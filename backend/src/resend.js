// Sends one sign-up email. The Worker never tells the browser how this went, and logs
// fixed messages only: Resend's replies can repeat the address.
const CONFIRM_URL = 'https://cseed.co/join/confirm/#';
const CONTACT = 'Questions? Write to questions@cseed.co.';

// Nothing the submitter typed goes in either email: they may have entered someone else's address.
function confirmEmail(token) {
  const link = CONFIRM_URL + token;
  const intro = 'Someone, hopefully you, asked to join cseed with this address.';
  const use = 'Open this link and press the button to become a member:';
  const expiry = 'The link works once, for 24 hours. If you get more than one, use the newest.';
  const ignore = "If you didn't sign up, ignore this email and nothing will happen.";
  return {
    subject: 'Confirm your cseed membership',
    text: [intro, `${use}\n${link}`, expiry, ignore, CONTACT, 'cseed'].join('\n\n'),
    html: `<p>${intro}</p><p>${use}</p><p><a href="${link}">Confirm my membership</a></p><p>Or paste this into your browser:<br>${link}</p><p>${expiry}</p><p>${ignore}</p><p>${CONTACT}</p><p>cseed</p>`,
  };
}

function alreadyMemberEmail() {
  const intro = 'Someone, hopefully you, asked to join cseed with this address.';
  const member = "You're already a member, so there's nothing left to do.";
  const ignore = "If that wasn't you, ignore this email. Nothing has changed.";
  return {
    subject: "You're already a cseed member",
    text: [intro, member, ignore, CONTACT, 'cseed'].join('\n\n'),
    html: `<p>${intro}</p><p>${member}</p><p>${ignore}</p><p>${CONTACT}</p><p>cseed</p>`,
  };
}

// Resolves to 'rejected' only when Resend definitely sent nothing.
export async function sendSignupEmail(env, to, token) {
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
        ...(token ? confirmEmail(token) : alreadyMemberEmail()),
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
