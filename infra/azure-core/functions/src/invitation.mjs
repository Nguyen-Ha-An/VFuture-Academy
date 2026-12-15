import { createHash } from 'node:crypto';

export function invitationContent({ roleId, expiresAt, token, locale }) {
  const vi = locale === 'vi';
  const role = roleId === 'teacher' ? (vi ? 'Giáo viên' : 'Teacher')
    : roleId === 'school_admin' ? (vi ? 'Quản trị viên trường' : 'School administrator')
    : (vi ? 'Thành viên' : 'Member');
  const title = vi ? 'Lời mời tham gia VFuture Academy' : 'You’re invited to VFuture Academy';
  const instructions = vi
    ? 'Đăng nhập bằng địa chỉ email nhận thư này, sau đó chọn “Chấp nhận lời mời” để tham gia trường.'
    : 'Sign in with the email address that received this message, then select “Accept invitation” to join your school.';
  const action = vi ? 'Xem lời mời' : 'Review invitation';
  const expiry = new Intl.DateTimeFormat(vi ? 'vi-VN' : 'en-GB', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(expiresAt));
  const deadline = (vi ? 'Hết hạn lúc ' : 'Expires ') + expiry + ' (UTC+7)';
  const note = vi ? 'Liên kết chỉ dùng được một lần. Vui lòng không chuyển tiếp thư này. Nếu bạn không biết về lời mời này, hãy bỏ qua email.'
    : 'This link works once. Please don’t forward it. If you weren’t expecting this invitation, you can ignore this email.';
  const fallback = vi ? 'Nếu nút trên không hoạt động, hãy mở liên kết sau' : 'If the button doesn’t work, open this link';
  const url = 'https://academy.vfuturelabs.org/invite/' + token;
  return {
    subject: title + ' · ' + role,
    plainText: [title, role, instructions, action + '\n' + url, deadline, note].join('\n\n'),
    html: `<!doctype html><html lang="${locale}"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f1f5f7;color:#142d39;font:16px/1.55 Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:30px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;table-layout:fixed;text-align:left;background:white;border-radius:14px;border-top:5px solid #006b60">
<tr><td style="padding:30px 7% 24px">
<strong style="font-size:19px;color:#006b60">VFuture Academy</strong>
<p style="margin:30px 0 8px;font-size:13px;letter-spacing:1px;text-transform:uppercase;color:#006b60;font-weight:bold">${role}</p>
<h1 style="font-size:28px;line-height:1.2;margin:0 0 16px">${title}</h1>
<p style="margin:0 0 24px">${instructions}</p>
<table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="#006b60" style="border-radius:8px;padding:13px 22px"><a href="${url}" style="color:white;font-weight:bold;text-decoration:none">${action} &rarr;</a></td></tr></table>
<p style="font-size:14px;margin:14px 0 24px">${deadline}</p>
<div style="border-top:1px solid #dbe5e8;padding-top:20px;color:#526673;font-size:13px">${fallback}<br>
<a href="${url}" style="word-break:break-all;overflow-wrap:anywhere;color:#006b60">${url}</a>
<p style="margin:16px 0 0">${note}</p></div></td></tr></table></td></tr></table></body></html>`,
  };
}

export async function submitInvitation(request, { store, sendMail }) {
  let input;
  try { input = await request.json(); } catch { return { status: 400 }; }
  const { id, email, expiresAt, token, locale } = input ?? {};
  const now = Date.now();
  if (typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id) ||
      typeof email !== 'string' || email.length > 254 || !/^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(email) ||
      typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token) ||
      typeof expiresAt !== 'string' || !(Date.parse(expiresAt) > now) ||
      !['vi', 'en'].includes(locale)) return { status: 400 };
  try {
    const recipient = createHash('sha256').update(email.toLowerCase()).digest('hex');
    await store.rateLimit('invite-' + recipient, now, 5);
    await store.rateLimit('invite-global', now, 100);
    await sendMail({ recipients: { to: [{ address: email }] }, content: invitationContent(input) },
      { requestId: id, firstSent: new Date(now).toUTCString() });
    return { status: 202 };
  } catch {
    return { status: 503 };
  }
}
