/* MANAGER — Collect: credit receipts (split from collect.js) */
/* ═════════════════════════════════════════════════════════════════
   Credit Receipt — compact modal for Mess Owes drawdown
   ═════════════════════════════════════════════════════════════════ */
function buildCreditReceiptText(d) {
  const messName = currentMess?.name || "Mess";
  const dt = d.timestamp.toLocaleString("en-IN", {
    day:"2-digit", month:"short", year:"numeric",
    hour:"2-digit", minute:"2-digit", hour12:true
  });
  const lines = [];
  lines.push(`CREDIT DRAWDOWN NOTICE`);
  lines.push(`─────────────────────`);
  lines.push(`Mess:    ${messName}`);
  lines.push(`Member:  ${d.member.name}`);
  lines.push(`Month:   ${d.monthLabel}`);
  lines.push(`Date:    ${dt}`);
  lines.push(``);
  lines.push(`Mess owed total:  ${fmtTk(d.messOwes)}`);
  lines.push(`─────────────────────`);
  if (d.cashNow > 0)  lines.push(`Cash handed back now:  ${fmtTk(d.cashNow)}`);
  if (d.newCarry > 0) lines.push(`Carried to ${d.nextMonthLabel}:  ${fmtTk(d.newCarry)}`);
  if (d.stillDue > 0.01) lines.push(`Still to return:  ${fmtTk(d.stillDue)}`);
  lines.push(`─────────────────────`);
  lines.push(d.stillDue > 0.01
    ? `Credit still to return: ${fmtTk(d.stillDue)}`
    : d.newCarry > 0
    ? `Remaining credit carried forward: ${fmtTk(d.newCarry)}`
    : `Credit fully settled`);
  lines.push(``);
  lines.push(`— sent from ${messName} manager`);
  return lines.join("\n");
}

function showCreditReceipt(d) {
  const messName = currentMess?.name || "Mess";
  const dt = d.timestamp.toLocaleString("en-IN", {
    day:"2-digit", month:"short", year:"numeric",
    hour:"2-digit", minute:"2-digit", hour12:true
  });

  const receiptNo = "CRD-"
    + d.timestamp.getFullYear()
    + String(d.timestamp.getMonth()+1).padStart(2,"0")
    + String(d.timestamp.getDate()).padStart(2,"0")
    + "-" + String(d.timestamp.getHours()).padStart(2,"0")
    + String(d.timestamp.getMinutes()).padStart(2,"0");

  const isFullySettled = d.newCarry === 0 && !(d.stillDue > 0.01);

  const phoneRaw = (d.member.phone || "").replace(/[^\d]/g, "");
  const phone = phoneRaw.length === 11 && phoneRaw.startsWith("0")
    ? "880" + phoneRaw.slice(1) : phoneRaw;
  const text = buildCreditReceiptText(d);
  const waUrl = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;

  const html = `
  <style>
    #crdt-modal{font-family:var(--font);max-width:420px;margin:0 auto;}
    .crdt-head{text-align:center;padding:4px 0 16px;border-bottom:2px dashed var(--border2);margin-bottom:16px;}
    .crdt-head-icon{font-size:30px;line-height:1;margin-bottom:6px;}
    .crdt-head-name{font-family:var(--font-serif);font-size:21px;font-weight:700;color:var(--text);}
    .crdt-head-sub{font-size:10px;color:var(--text3);letter-spacing:.8px;text-transform:uppercase;margin-top:3px;}
    .crdt-badge{display:inline-block;margin-top:8px;padding:3px 10px;border-radius:20px;font-size:10px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;}
    .crdt-badge-ok{background:var(--green-bg);color:var(--green);border:1px solid rgba(76,175,130,.3);}
    .crdt-badge-fwd{background:var(--blue-bg,rgba(52,152,219,.1));color:var(--blue);border:1px solid rgba(52,152,219,.3);}
    .crdt-meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 12px;background:var(--bg3);border-radius:8px;padding:10px 14px;margin-bottom:14px;}
    .crdt-ml{display:flex;flex-direction:column;gap:1px;}
    .crdt-ml span:first-child{font-size:9px;text-transform:uppercase;letter-spacing:.6px;color:var(--text3);}
    .crdt-ml span:last-child{font-size:12px;font-weight:600;color:var(--text);}
    .crdt-hero{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;background:var(--green-bg);border:2px solid rgba(76,175,130,.45);border-radius:10px;margin-bottom:14px;}
    .crdt-hero-lbl{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:var(--green);}
    .crdt-hero-sub{font-size:11px;color:var(--text3);margin-top:2px;}
    .crdt-hero-amt{font-size:26px;font-weight:800;color:var(--green);}
    .crdt-sec{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.9px;color:var(--text3);display:flex;align-items:center;gap:8px;margin:14px 0 7px;}
    .crdt-sec::after{content:'';flex:1;height:1px;background:var(--border2);}
    .crdt-row{display:flex;justify-content:space-between;align-items:center;padding:10px 13px;background:var(--bg3);border-radius:7px;margin-bottom:6px;}
    .crdt-row-left{display:flex;align-items:center;gap:10px;}
    .crdt-row-ico{font-size:18px;line-height:1;}
    .crdt-row-lbl{font-size:13px;font-weight:600;color:var(--text);}
    .crdt-row-sub{font-size:10px;color:var(--text3);margin-top:1px;}
    .crdt-row-val{font-size:15px;font-weight:800;}
    .crdt-hr{border:none;border-top:2px dashed var(--border2);margin:14px 0;}
    .crdt-net{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-radius:10px;margin-top:12px;font-weight:800;font-size:15px;}
    .crdt-net-ok{background:var(--green-bg);border:2px solid rgba(76,175,130,.45);}
    .crdt-net-fwd{background:var(--bg3);border:2px solid var(--blue);}
    .crdt-foot{text-align:center;padding:12px 0 2px;border-top:2px dashed var(--border2);margin-top:14px;}
    .crdt-foot-txt{font-size:10px;color:var(--text3);letter-spacing:.4px;}
    .crdt-btns{display:flex;gap:7px;flex-wrap:wrap;margin-top:14px;}
    .crdt-btns .btn{flex:1;min-width:90px;justify-content:center;}
  </style>

  <div id="crdt-modal">

    <!-- ── Header ── -->
    <div class="crdt-head">
      <div class="crdt-head-icon">${ic("bank")}</div>
      <div class="crdt-head-name">${escapeHtml(messName)}</div>
      <div class="crdt-head-sub">Credit Drawdown Receipt</div>
      <span class="crdt-badge ${isFullySettled ? 'crdt-badge-ok' : 'crdt-badge-fwd'}">
        ${isFullySettled ? "" + ic("check") + " Fully Settled" : (d.stillDue > 0.01 ? ic("clock") + " Partially Returned" : ic("undo") + " Partially Carried")}
      </span>
    </div>

    <!-- ── Meta grid ── -->
    <div class="crdt-meta">
      <div class="crdt-ml">
        <span>Receipt No.</span>
        <span style="font-family:monospace;font-size:11px">${receiptNo}</span>
      </div>
      <div class="crdt-ml">
        <span>Date &amp; Time</span>
        <span style="font-size:11px">${dt}</span>
      </div>
      <div class="crdt-ml" style="margin-top:5px">
        <span>Member</span>
        <span>${d.member.name}</span>
      </div>
      <div class="crdt-ml" style="margin-top:5px">
        <span>Settlement Month</span>
        <span>${d.monthLabel}</span>
      </div>
    </div>

    <!-- ── Mess owed hero ── -->
    <div class="crdt-hero">
      <div>
        <div class="crdt-hero-lbl">Mess Owed to Member</div>
        <div class="crdt-hero-sub">Total credit for ${d.monthLabel}</div>
      </div>
      <div class="crdt-hero-amt">${fmtTk(d.messOwes)}</div>
    </div>

    <!-- ── Breakdown ── -->
    <div class="crdt-sec">Credit Breakdown</div>

    ${d.cashNow > 0 ? `
    <div class="crdt-row">
      <div class="crdt-row-left">
        <span class="crdt-row-ico">${ic("cash")}</span>
        <div>
          <div class="crdt-row-lbl">Cash Handed Back</div>
          <div class="crdt-row-sub">Given to ${d.member.name} now</div>
        </div>
      </div>
      <span class="crdt-row-val" style="color:var(--green)">${fmtTk(d.cashNow)}</span>
    </div>` : ""}

    ${d.newCarry > 0 ? `
    <div class="crdt-row" style="border:1px solid var(--blue)">
      <div class="crdt-row-left">
        <span class="crdt-row-ico">${ic("undo")}</span>
        <div>
          <div class="crdt-row-lbl">Carried to ${d.nextMonthLabel}</div>
          <div class="crdt-row-sub">Auto-deducted from utility bills</div>
        </div>
      </div>
      <span class="crdt-row-val" style="color:var(--blue)">${fmtTk(d.newCarry)}</span>
    </div>` : ""}

    ${d.cashNow === 0 && d.newCarry === 0 ? `
    <div class="crdt-row" style="color:var(--text3);font-size:12px;justify-content:center">
      No action recorded.
    </div>` : ""}

    <hr class="crdt-hr">

    <!-- ── Final status ── -->
    <div class="crdt-net ${isFullySettled ? 'crdt-net-ok' : 'crdt-net-fwd'}">
      <span>Credit Status</span>
      <span style="color:${isFullySettled ? 'var(--green)' : 'var(--blue)'}">
        ${isFullySettled ? "" + ic("check") + " Fully settled" : _retStatus(d, fmtTk)}
      </span>
    </div>

    <!-- ── Footer ── -->
    <div class="crdt-foot">
      <div class="crdt-foot-txt">— Generated by ${escapeHtml(messName)} Manager —</div>
      ${d.member.phone ? "" : `<div style="font-size:10px;color:var(--text3);margin-top:4px">${ic("lightbulb")} Add ${d.member.name}'s phone to enable direct WhatsApp</div>`}
    </div>

    <!-- ── Actions ── -->
    <div class="crdt-btns">
      <button class="btn btn-primary btn-sm" data-on-click="copyCreditReceipt(this)">${ic("clipboard")} Copy</button>
      <a class="btn btn-sm" href="${waUrl}" target="_blank" rel="noopener"
         style="background:#25D366;border:1px solid #1fb759;color:#fff;display:flex;align-items:center;justify-content:center;gap:4px;text-decoration:none;border-radius:var(--radius-sm)">
        ${ic("message")} WhatsApp
      </a>
      <button class="btn btn-ghost btn-sm" data-on-click="printCreditReceipt()">${ic("print")} Print</button>
      <button class="btn btn-ghost btn-sm" data-on-click="closeModal()" style="margin-left:auto">${ic("x")} Close</button>
    </div>

  </div>`;

  window._lastCreditReceiptText = text;
  window._lastCreditReceiptData = d;
  document.getElementById("modal-content").innerHTML = html;
  document.querySelector(".modal").classList.remove("modal-wide");
  openModal();
}

async function copyCreditReceipt(btn) {
  const text = window._lastCreditReceiptText || "";
  try {
    await navigator.clipboard.writeText(text);
    if (btn) { const o = btn.textContent; btn.textContent = "Copied"; setTimeout(() => btn.textContent = o, 1600); }
    toast("Receipt copied to clipboard", "success");
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast("Receipt copied", "success"); }
    catch (_) { toast("Copy failed", "error"); }
    document.body.removeChild(ta);
  }
}

function printCreditReceipt() {
  const d = window._lastCreditReceiptData;
  if (!d) { toast("No receipt data", "error"); return; }

  const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
  let w, frame;
  if (isSafari) {
    w = window.open("", "_blank", "width=480,height=700");
    if (!w) { toast("Pop-up blocked — allow pop-ups to print", "error"); return; }
  } else {
    frame = document.getElementById("_crdt-print-frame");
    if (frame) frame.remove();
    frame = document.createElement("iframe");
    frame.id = "_crdt-print-frame";
    frame.style.cssText = "position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;";
    document.body.appendChild(frame);
    w = frame.contentWindow;
  }

  const messName = currentMess?.name || "Mess";
  const dt = d.timestamp.toLocaleString("en-IN", {
    day:"2-digit", month:"short", year:"numeric",
    hour:"2-digit", minute:"2-digit", hour12:true,
  });
  const receiptNo = "CRD-"
    + d.timestamp.getFullYear()
    + String(d.timestamp.getMonth()+1).padStart(2,"0")
    + String(d.timestamp.getDate()).padStart(2,"0")
    + "-" + String(d.timestamp.getHours()).padStart(2,"0")
    + String(d.timestamp.getMinutes()).padStart(2,"0");

  const isFullySettled = d.newCarry === 0 && !(d.stillDue > 0.01);
  const fmtTkP = (v) => "৳" + Number(v).toLocaleString("en-IN", {minimumFractionDigits:0, maximumFractionDigits:2});

  w.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Credit Receipt — ${d.member.name}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0;}
    body{font-family:'Segoe UI',Arial,sans-serif;background:#fff;color:#222;padding:28px 24px;max-width:440px;margin:0 auto;}
    .head{text-align:center;padding-bottom:16px;border-bottom:2px dashed #ccc;margin-bottom:16px;}
    .head-icon{font-size:32px;line-height:1;margin-bottom:6px;}
    .head-name{font-size:22px;font-weight:700;}
    .head-sub{font-size:10px;color:#888;text-transform:uppercase;letter-spacing:.8px;margin-top:3px;}
    .badge{display:inline-block;margin-top:8px;padding:3px 12px;border-radius:20px;font-size:10px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;}
    .badge-ok{background:#e8f8f0;color:#27ae60;border:1px solid #b2dfce;}
    .badge-fwd{background:#ebf5fb;color:#2980b9;border:1px solid #aed6f1;}
    .meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 14px;background:#f7f7f7;border-radius:8px;padding:10px 14px;margin-bottom:14px;border:1px solid #eee;}
    .ml{display:flex;flex-direction:column;gap:1px;}
    .ml-lbl{font-size:9px;text-transform:uppercase;letter-spacing:.6px;color:#999;}
    .ml-val{font-size:12px;font-weight:600;color:#222;}
    .hero{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;background:#e8f8f0;border:2px solid #b2dfce;border-radius:10px;margin-bottom:14px;}
    .hero-lbl{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:#27ae60;}
    .hero-sub{font-size:11px;color:#999;margin-top:2px;}
    .hero-amt{font-size:26px;font-weight:800;color:#27ae60;}
    .sec{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.9px;color:#aaa;display:flex;align-items:center;gap:8px;margin:14px 0 7px;}
    .sec::after{content:'';flex:1;height:1px;background:#ddd;}
    .row{display:flex;justify-content:space-between;align-items:center;padding:10px 13px;background:#f7f7f7;border-radius:7px;margin-bottom:6px;}
    .row-left{display:flex;align-items:center;gap:10px;}
    .row-ico{font-size:18px;line-height:1;}
    .row-lbl{font-size:13px;font-weight:600;color:#222;}
    .row-sub{font-size:10px;color:#888;margin-top:1px;}
    .row-val{font-size:15px;font-weight:800;}
    .divider{border:none;border-top:2px dashed #ccc;margin:14px 0;}
    .net{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-radius:10px;margin-top:12px;font-weight:800;font-size:15px;}
    .net-ok{background:#e8f8f0;border:2px solid #b2dfce;}
    .net-fwd{background:#ebf5fb;border:2px solid #aed6f1;}
    .foot{text-align:center;padding:12px 0 2px;border-top:2px dashed #ccc;margin-top:16px;}
    .foot-txt{font-size:10px;color:#aaa;letter-spacing:.4px;}
    @media print{body{padding:16px 14px;}@page{margin:10mm;size:A5;}}
  </style>
</head>
<body>
  <div class="head">
    <div class="head-icon">${ic("bank")}</div>
    <div class="head-name">${escapeHtml(messName)}</div>
    <div class="head-sub">Credit Drawdown Receipt</div>
    <span class="badge ${isFullySettled ? 'badge-ok' : 'badge-fwd'}">${isFullySettled ? "" + ic("check") + " Fully Settled" : (d.stillDue > 0.01 ? ic("clock") + " Partially Returned" : ic("undo") + " Partially Carried")}</span>
  </div>

  <div class="meta">
    <div class="ml"><span class="ml-lbl">Receipt No.</span><span class="ml-val" style="font-family:monospace;font-size:11px">${receiptNo}</span></div>
    <div class="ml"><span class="ml-lbl">Date &amp; Time</span><span class="ml-val" style="font-size:11px">${dt}</span></div>
    <div class="ml" style="margin-top:5px"><span class="ml-lbl">Member</span><span class="ml-val">${d.member.name}</span></div>
    <div class="ml" style="margin-top:5px"><span class="ml-lbl">Settlement Month</span><span class="ml-val">${d.monthLabel}</span></div>
  </div>

  <div class="hero">
    <div>
      <div class="hero-lbl">Mess Owed to Member</div>
      <div class="hero-sub">Total credit for ${d.monthLabel}</div>
    </div>
    <div class="hero-amt">${fmtTkP(d.messOwes)}</div>
  </div>

  <div class="sec">Credit Breakdown</div>

  ${d.cashNow > 0 ? `
  <div class="row">
    <div class="row-left">
      <span class="row-ico">${ic("cash")}</span>
      <div>
        <div class="row-lbl">Cash Handed Back</div>
        <div class="row-sub">Given to ${d.member.name} now</div>
      </div>
    </div>
    <span class="row-val" style="color:#27ae60">${fmtTkP(d.cashNow)}</span>
  </div>` : ""}

  ${d.newCarry > 0 ? `
  <div class="row" style="border:1px solid #aed6f1">
    <div class="row-left">
      <span class="row-ico">${ic("undo")}</span>
      <div>
        <div class="row-lbl">Carried to ${d.nextMonthLabel}</div>
        <div class="row-sub">Auto-deducted from utility bills</div>
      </div>
    </div>
    <span class="row-val" style="color:#2980b9">${fmtTkP(d.newCarry)}</span>
  </div>` : ""}

  <hr class="divider">

  <div class="net ${isFullySettled ? 'net-ok' : 'net-fwd'}">
    <span>Credit Status</span>
    <span style="color:${isFullySettled ? '#27ae60' : '#2980b9'}">
      ${isFullySettled ? "" + ic("check") + " Fully settled" : _retStatus(d, fmtTkP)}
    </span>
  </div>

  <div class="foot">
    <div class="foot-txt">— Generated by ${escapeHtml(messName)} Manager —</div>
  </div>
</body>
</html>`);
  w.document.close();
  if (isSafari) {
    setTimeout(() => { w.focus(); w.print(); }, 250);
  } else {
    frame.onload = function() { setTimeout(() => { w.focus(); w.print(); }, 250); };
  }
}
