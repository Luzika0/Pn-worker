// Keep the support chat independent of sign-in, bot alerts and customer data.
export const plane = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.5 3.3 2.3 10.8c-1.4.5-1.4 1.3-.25 1.65l4.95 1.5 11.45-7.2c.5-.28.94-.12.56.22L9.7 15.4l-.35 4.91c.51 0 .76-.24 1.04-.51l2.48-2.4 5.14 3.8c.94.52 1.6.24 1.83-.87l3.08-15.51c.32-1.38-.5-1.98-1.42-1.52Z"/></svg>`;
const username = "mengleangpanha";
export const supportLink = `<a class="tg-support" href="https://t.me/${username}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" title="@${username}">
  ${plane}<span data-km="ជំនួយតាម Telegram">Telegram support</span>
  <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13 13 3M4 3h9v9"/></svg>
</a>`;

export const supportStyles = `
.tg-support{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:fit-content;max-width:100%;
  min-height:44px;padding:8px 13px;border:1px solid #b8e1e0;border-radius:13px;background:#f0ffff;color:#075b61;
  font-size:14px;font-weight:750;line-height:1.5;text-align:center;text-decoration:none}
.tg-support svg{width:18px;height:18px;flex:none}
.tg-support svg:last-child{width:12px;height:12px}
.tg-support:hover{background:#daf6f5;border-color:#6abebb}
.tg-support:focus-visible{outline:3px solid #b45100;outline-offset:3px}
.plan-intro .tg-support,.sign-card .tg-support{margin-top:12px}
#faq .tg-support{margin-top:22px}
.support-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:space-between}
@media(max-width:540px){.support-actions{width:100%}}
@media(max-width:374px){.tg-support{font-size:13px;gap:6px;padding-inline:9px}.support-actions{gap:6px}}
`;
