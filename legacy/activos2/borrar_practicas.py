"""Borrar prácticas por pedido del instructor (2026-11-30). Se usa una sola vez.

Si existe borrar_practicas.json junto a la app ({"ejercicios": {"10": "título exacto", ...}}), al arrancar:
1) copia la base de datos a respaldo_2026-11-30_antes_borrar_practicas/, 2) borra cada ejercicio SOLO si su título
coincide exactamente, junto con sus libros de práctica (igual que el botón Eliminar), 3) deja el resumen en
borrar_practicas.json.aplicado.txt y renombra el archivo a .aplicado.
"""
import json
import os
import sqlite3

TABLAS = ("asientos", "documentos", "kardex", "depreciaciones", "novedades", "activos", "extractos", "conciliaciones",
          "productos", "terceros", "bancos", "cuentas")


def aplicar(db_path, aqui):
    ruta = os.path.join(aqui, "borrar_practicas.json")
    if not os.path.exists(ruta):
        return
    with open(ruta, encoding="utf-8") as fh:
        pedido = json.load(fh).get("ejercicios") or {}
    carpeta = os.path.join(aqui, "respaldo_2026-11-30_antes_borrar_practicas")
    os.makedirs(carpeta, exist_ok=True)
    con = sqlite3.connect(db_path)
    resp = sqlite3.connect(os.path.join(carpeta, os.path.basename(db_path)))
    con.backup(resp)
    resp.close()
    hay = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    out = []
    try:
        for xid, titulo in pedido.items():
            r = con.execute("SELECT titulo FROM ejercicios WHERE id=?", (int(xid),)).fetchone()
            if not r:
                out.append(f"{xid}: no existe")
                continue
            if r[0] != titulo:
                out.append(f"{xid}: NO se borró, el título es «{r[0]}»")
                continue
            libros = [x[0] for x in con.execute("SELECT id FROM empresas WHERE ejercicio_id=?", (int(xid),))]
            for lid in libros:
                for t in TABLAS:
                    if t in hay:
                        con.execute(f"DELETE FROM {t} WHERE empresa_id=?", (lid,))
                con.execute("DELETE FROM empresas WHERE id=?", (lid,))
            con.execute("DELETE FROM ejercicios WHERE id=?", (int(xid),))
            out.append(f"{xid}: borrado «{titulo}» ({len(libros)} libros)")
        con.commit()
    finally:
        con.close()
    with open(ruta + ".aplicado.txt", "w", encoding="utf-8") as fh:
        fh.write("\n".join(out))
    os.replace(ruta, ruta + ".aplicado")
