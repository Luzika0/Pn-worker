// Keep D1 exception text and any SQL/parameters out of the public response
// and logs. Different client versions can wrap the underlying error in cause.
export function databaseReason(error: unknown): string {
    let message = "";
    for (let i=0; i<3 && error instanceof Error; i++) {
        message += " " + error.message;
        error = error.cause;
    }
    if (/no such (table|column|view)|has no column|malformed database schema/i.test(message)) return "database_schema";
    if (/overloaded|too many requests|queued for too long|SQLITE_BUSY|database is locked/i.test(message)) return "database_busy";
    if (/daily.{0,80}limit|quota|SQLITE_FULL|storage limit|database or disk is full/i.test(message)) return "database_limit";
    if (/unauthorized|not authorized|permission denied|not found|does not exist/i.test(message)) return "database_binding";
    if (/timed? ?out|connection lost|disconnected|object.{0,24}reset|network error/i.test(message)) return "database_unavailable";
    return "database_error";
}

export async function checkDatabase(db: D1Database) {
    // Exercise the same view, meter and lease indexes as admission. Return
    // only a constant. Empty databases with a valid schema are ready too.
    await db.prepare(`SELECT 1 AS ok FROM vpn_access a
        LEFT JOIN vpn_meter q ON q.uuid=a.uuid AND q.epoch=a.quota_epoch
        LEFT JOIN vpn_leases l ON l.uuid=a.uuid AND l.spent IS NULL AND l.deadline>unixepoch()
        LIMIT 1`).first();
}

// Give foreground admissions room between transactions during the scheduled
// sweep. Keep the five-minute grace period and never refund an unknown spend.
export async function sweepLeases(db: D1Database) {
    const remove = db.prepare(`DELETE FROM vpn_leases WHERE rowid IN
        (SELECT rowid FROM vpn_leases WHERE deadline<unixepoch()-300 ORDER BY deadline LIMIT 1000)`);
    for (let batch=0; batch<100; batch++) {
        const {meta} = await remove.run();
        if (meta.changes < 1000) break;
    }
    await db.prepare(`UPDATE vpn_meter SET ip='' WHERE ip<>'' AND NOT EXISTS
        (SELECT 1 FROM vpn_leases WHERE vpn_leases.uuid=vpn_meter.uuid
        AND spent IS NULL AND deadline>unixepoch())`).run();
}
