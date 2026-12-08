"""Empresa de taller con PEPS (2026-12-07).
Si el nombre de la empresa de taller (ejercicio) dice «PEPS», cada libro de esa práctica (instructor y aprendices)
nace con la fórmula PEPS. Las demás prácticas siguen con promedio ponderado, como siempre."""
import json


def instalar(g):
    db = g["db"]
    base = g["llenar_practica"]

    def poner_peps(lid, xid):
        x = db().execute("SELECT titulo FROM ejercicios WHERE id=?", (xid,)).fetchone()
        if not x or "PEPS" not in (x["titulo"] or "").upper():
            return
        if db().execute("SELECT 1 FROM kardex WHERE empresa_id=? AND tipo NOT IN ('SI') LIMIT 1", (lid,)).fetchone():
            return  # ya tiene movimientos: el método no se cambia
        db().execute("UPDATE empresas SET metodo_inv='peps' WHERE id=?", (lid,))
        # saldos iniciales sin capas: una sola capa con lo que haya
        for p in db().execute("SELECT id, stock, valor, capas FROM productos WHERE empresa_id=?", (lid,)).fetchall():
            if (p["stock"] or 0) > 0 and (p["capas"] or "[]") in ("[]", "", None):
                db().execute("UPDATE productos SET capas=? WHERE id=?", (json.dumps([[p["stock"], p["valor"] or 0]]), p["id"]))

    def llenar_practica(lid, xid, uid):
        base(lid, xid, uid)
        try:
            if xid:
                poner_peps(lid, xid)
        except Exception:  # noqa: BLE001
            g["app"].logger.exception("peps_practica")

    g["llenar_practica"] = llenar_practica
    g["poner_peps_practica"] = poner_peps
