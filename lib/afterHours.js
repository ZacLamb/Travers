// After-hours phone swap.
// From 6:00 PM to 8:00 AM Eastern, every visible phone number and every tel:/sms: link
// on the page switches to the after-hours line. The <head> (title, meta description,
// schema) keeps the main number so Google always sees one consistent business number.

const TIME_ZONE = 'America/New_York';
const START_HOUR = 18; // 6 PM Eastern
const END_HOUR = 8;    // 8 AM Eastern

// Main number -> after-hours number, in every format used on the site (longest first).
const SWAPS = [
  ['+1-508-888-9432', '+1-508-958-8354'],
  ['+15088889432', '+15089588354'],
  ['(508) 888-9432', '(508) 958-8354'],
  ['508-888-9432', '508-958-8354'],
  ['508.888.9432', '508.958.8354'],
  ['5088889432', '5089588354'],
];

function easternHour(date = new Date()) {
  const hour = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    hour: 'numeric',
    hourCycle: 'h23',
  }).format(date);
  return Number(hour);
}

function isAfterHours(date = new Date()) {
  const h = easternHour(date);
  return h >= START_HOUR || h < END_HOUR;
}

function swapNumbers(text) {
  let out = text;
  for (const [day, night] of SWAPS) out = out.split(day).join(night);
  return out;
}

function swapBody(body) {
  const cut = body.indexOf('</head>');
  if (cut === -1) return swapNumbers(body);
  return body.slice(0, cut) + swapNumbers(body.slice(cut));
}

// Express middleware: rewrites outgoing text responses after hours and keeps pages
// from being cached, so visitors never see the wrong number when the hour flips.
function afterHoursPhone(req, res, next) {
  const send = res.send.bind(res);
  res.send = (body) => {
    if (typeof body === 'string') {
      const isHtml = body.includes('</head>') || body.trimStart().startsWith('<');
      if (isHtml) res.set('Cache-Control', 'no-cache');
      if (isAfterHours()) body = swapBody(body);
    }
    return send(body);
  };
  next();
}

module.exports = { afterHoursPhone, isAfterHours, swapBody };
