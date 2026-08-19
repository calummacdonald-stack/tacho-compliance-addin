/* letter.js — EC 561/2006 infringement letter renderer */

const VIOLATION_MAP = {
  Driving: {
    description: 'Continuous driving period exceeded 4 hours 30 minutes without a qualifying 45-minute break',
    legalRef: 'EC 561/2006, Article 7',
    severity: 'Serious'
  },
  DailyDriving: {
    description: 'Daily driving time exceeded the permitted limit of 9 hours (or 10-hour extension where applicable)',
    legalRef: 'EC 561/2006, Article 6(1)',
    severity: 'Serious'
  },
  CycleDriving: {
    description: 'Weekly driving time exceeded 56 hours, or fortnightly total exceeded 90 hours across two consecutive weeks',
    legalRef: 'EC 561/2006, Article 6(2) & 6(3)',
    severity: 'Very Serious'
  },
  DailyRest: {
    description: 'Daily rest period of 11 hours (or reduced 9-hour rest where permitted) was not achieved within the 24-hour window',
    legalRef: 'EC 561/2006, Article 8(2)',
    severity: 'Serious'
  },
  Rest: {
    description: 'Required rest or break period was not taken within the specified timeframe',
    legalRef: 'EC 561/2006, Article 7 & 8',
    severity: 'Serious'
  }
};

function formatDuration(seconds) {
  if (!seconds) return 'N/A';
  const h = Math.floor(Math.abs(seconds) / 3600);
  const m = Math.floor((Math.abs(seconds) % 3600) / 60);
  return `${h}h ${m}m`;
}

function formatDate(dateStr) {
  if (!dateStr) return 'N/A';
  return new Date(dateStr).toLocaleDateString('en-GB', {
    day: '2-digit', month: 'long', year: 'numeric'
  });
}

function formatDateTime(dateStr) {
  if (!dateStr) return 'N/A';
  return new Date(dateStr).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}

function generateLetter({ driver, violations, periodFrom, periodTo, managerName, companyName }) {
  const today = new Date().toLocaleDateString('en-GB', {
    day: '2-digit', month: 'long', year: 'numeric'
  });

  const violationRows = violations.map(v => {
    const info = VIOLATION_MAP[v.type] || {
      description: v.type,
      legalRef: 'EC 561/2006',
      severity: 'Serious'
    };
    const severityColor = info.severity === 'Very Serious' ? '#c0392b' : '#d68910';

    return `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:12px;">${info.description}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:12px;white-space:nowrap;">${formatDateTime(v.fromDate)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:12px;">${formatDuration(v.drivingDuration)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:12px;">${info.legalRef}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:12px;color:${severityColor};font-weight:600;">${info.severity}</td>
      </tr>`;
  }).join('');

  const employeeRef = driver.employeeNo ? `<br>Employee No: ${driver.employeeNo}` : '';

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <style>
    body {
      font-family: Arial, Helvetica, sans-serif;
      font-size: 13px;
      color: #1a1a1a;
      line-height: 1.6;
      margin: 0;
      padding: 0;
      background: #fff;
    }
    .page {
      max-width: 720px;
      margin: 0 auto;
      padding: 40px 48px;
    }
    .letterhead {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0f3557;
      padding-bottom: 16px;
      margin-bottom: 24px;
    }
    .company-name {
      font-size: 20px;
      font-weight: 700;
      color: #0f3557;
    }
    .company-sub {
      font-size: 11px;
      color: #5a6478;
      margin-top: 2px;
    }
    .letter-date {
      font-size: 13px;
      color: #2c3e50;
      text-align: right;
    }
    .confidential {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 1px;
      color: #c0392b;
      margin-bottom: 20px;
      text-transform: uppercase;
    }
    .addressee {
      margin-bottom: 24px;
      font-size: 13px;
    }
    .re-line {
      background: #f4f6f8;
      border-left: 4px solid #0f3557;
      padding: 10px 14px;
      font-weight: 600;
      font-size: 13px;
      margin-bottom: 20px;
      color: #0f3557;
    }
    p { margin-bottom: 14px; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 20px 0;
      font-size: 12px;
    }
    thead tr { background: #0f3557; color: #fff; }
    th { padding: 9px 10px; text-align: left; font-size: 11px; }
    tbody tr:nth-child(even) { background: #f9fafb; }
    .signature-block {
      margin-top: 32px;
      border-top: 1px solid #dde1e7;
      padding-top: 20px;
    }
    .ack-block {
      margin-top: 32px;
      border: 1px solid #dde1e7;
      padding: 16px;
      border-radius: 4px;
      background: #f9fafb;
    }
    .ack-block h4 {
      font-size: 12px;
      color: #5a6478;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-bottom: 12px;
    }
    .sig-line {
      display: flex;
      gap: 40px;
      margin-top: 10px;
    }
    .sig-field {
      flex: 1;
      border-bottom: 1px solid #2c3e50;
      padding-bottom: 2px;
      font-size: 11px;
      color: #7f8c9a;
      min-width: 140px;
    }
    .footer {
      margin-top: 32px;
      font-size: 10px;
      color: #8fa3b8;
      border-top: 1px solid #eee;
      padding-top: 12px;
      text-align: center;
    }
  </style>
</head>
<body>
<div class="page">

  <div class="letterhead">
    <div>
      <div class="company-name">${companyName || 'Fleet Operations'}</div>
      <div class="company-sub">Tachograph Compliance &amp; Driver Hours Management</div>
    </div>
    <div class="letter-date">${today}</div>
  </div>

  <div class="confidential">Private &amp; Confidential</div>

  <div class="addressee">
    <strong>${driver.firstName} ${driver.lastName}</strong>${employeeRef}
  </div>

  <div class="re-line">
    Re: Tachograph Compliance Notice &mdash; ${formatDate(periodFrom)} to ${formatDate(periodTo)}
  </div>

  <p>Dear ${driver.firstName},</p>

  <p>
    Following a review of your tachograph records within our fleet management system (Geotab MyGeotab),
    we have identified the following infringement(s) of the applicable drivers' hours regulations.
    These regulations are set out in EC Regulation 561/2006 as assimilated into UK law and continue
    to apply to all in-scope vehicles operating in Great Britain.
  </p>

  <p><strong>Infringements identified during the review period:</strong></p>

  <table>
    <thead>
      <tr>
        <th>Infringement</th>
        <th>Date / Time</th>
        <th>Duration</th>
        <th>Legal Reference</th>
        <th>Severity</th>
      </tr>
    </thead>
    <tbody>
      ${violationRows}
    </tbody>
  </table>

  <p>
    These infringements represent a breach of your obligations under drivers' hours legislation.
    Non-compliance carries risk of enforcement action by the Driver and Vehicle Standards Agency (DVSA),
    including fixed penalties of up to &pound;300 per offence, and may have consequences for the company's
    Operator Compliance Risk Score (OCRS) and operator licence.
  </p>

  <p>
    We take compliance seriously and are committed to supporting you in meeting your obligations.
    Please review the details above carefully. If you believe any infringement has been recorded in error,
    or if there are mitigating circumstances you wish to bring to our attention, please contact your
    transport manager within <strong>5 working days</strong> of receiving this notice.
  </p>

  <p>
    Where infringements are confirmed, we expect an improvement in compliance going forward.
    Continued or repeated breaches may result in further action in line with company disciplinary procedures.
  </p>

  <p>
    This letter has been generated automatically from tachograph data recorded and analysed by
    Geotab MyGeotab. Records are retained in line with EC 561/2006 requirements (minimum 12 months,
    standard retention 24 months).
  </p>

  <div class="signature-block">
    <p>Yours sincerely,</p>
    <br/>
    <strong>${managerName || 'Transport Manager'}</strong><br/>
    <span style="font-size:12px;color:#5a6478;">${companyName || 'Fleet Operations'}</span>
  </div>

  <div class="ack-block">
    <h4>Driver Acknowledgement</h4>
    <p style="font-size:12px;margin-bottom:14px;">
      I confirm that I have received, read, and understood this compliance notice.
    </p>
    <div class="sig-line">
      <div class="sig-field">Driver signature: &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</div>
      <div class="sig-field">Print name: &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</div>
      <div class="sig-field">Date: &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</div>
    </div>
  </div>

  <div class="footer">
    Generated by Geotab MyGeotab Tachograph Compliance Module &bull; EC 561/2006 &bull;
    Ref: ${driver.id || ''} &bull; ${today}
  </div>

</div>
</body>
</html>`;
}
