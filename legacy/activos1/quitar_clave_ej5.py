import sqlite3, shutil, os, datetime
D = "/home/kiper/activos1/data/activos.db"
R = "/home/kiper/activos1/respaldo_antes_quitar_clave_ej5"
os.makedirs(R, exist_ok=True)
src = sqlite3.connect(D); dst = sqlite3.connect(os.path.join(R, "activos.db")); src.backup(dst); dst.close()
antes = src.execute("SELECT id,titulo,clave_id,clave_json FROM ejercicios WHERE id=5").fetchone()
src.execute("UPDATE ejercicios SET clave_id=NULL, clave_json=NULL WHERE id=5 AND titulo LIKE 'EJERCICIO 23%'")
src.commit()
despues = src.execute("SELECT id,titulo,clave_id,clave_json FROM ejercicios WHERE id=5").fetchone()
open(os.path.join(R, "resultado.txt"), "w").write(f"{datetime.datetime.now()}\nantes {antes}\ndespues {despues}\n")
print("OK", antes, despues)
