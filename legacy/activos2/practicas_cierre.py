"""Crea las prácticas de cierre de Activos II (inventarios y otros activos) como ejercicios SIN PUBLICAR.
Lee practicas_cierre.json (en la misma carpeta). Cada práctica usa «solo_clave»: solo se revisan los saldos de su clave.
Se instala una sola vez por práctica (marca en settings). Uso, al final de activos2_app.py (o activos_app.py v3.0):
    try:
        import practicas_cierre; practicas_cierre.crear(DB, ahora, AQUI)
    except Exception as _e_pc:
        print("Prácticas de cierre no se crearon:", _e_pc)
"""
import json, os, sqlite3


def crear(db_path, ahora, aqui):
    p = os.path.join(aqui, "practicas_cierre.json")
    if not os.path.exists(p):
        return 0
    with open(p, encoding="utf-8") as fh:
        lista = json.load(fh)
    con = sqlite3.connect(db_path)
    n = 0
    try:
        for cfg in lista:
            marca = "practica_cierre_" + str(cfg["id"])
            if con.execute("SELECT 1 FROM settings WHERE k=?", (marca,)).fetchone():
                continue
            cj = {"puntos": cfg["puntos"], "fuente": cfg.get("fuente", "Práctica de cierre"), "fecha": ahora(), "solo_clave": True}
            cur = con.execute("INSERT INTO ejercicios(titulo,hasta,clave_id,grupos,publicado,orden,creado,clave_json) VALUES(?,?,?,?,?,?,?,?)",
                              (cfg["titulo"], cfg["hasta"], None, "[]", 0, int(cfg.get("orden", 0)), ahora(), json.dumps(cj, ensure_ascii=False)))
            con.execute("INSERT INTO settings(k,v) VALUES(?,?)", (marca, str(cur.lastrowid)))
            n += 1
        con.commit()
    finally:
        con.close()
    return n
