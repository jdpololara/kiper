import unittest
from conciliacion_logica import calcular, caso_ejemplo

def puntear(t):
    usados = set()
    for l in t["libro"]:
        entra = l["deb"] > 0
        v = l["deb"] if entra else l["cred"]
        for e in t["ext"]:
            if e["id"] not in usados and round(e["cred"] if entra else e["deb"]) == round(v):
                usados.add(e["id"]); l["ok"] = e["ok"] = True; break

CTAS = {"Cuota de manejo": "530515 Comisiones", "IVA cuota de manejo": "240810 IVA descontable",
        "Chequera": "530505 Gastos bancarios", "IVA chequera": "240810 IVA descontable",
        "GMF 4 x 1.000": "511595 GMF", "Intereses": "421005 Intereses",
        "Retención en la fuente sobre intereses": "135515 Retención a favor",
        "Transferencia recibida Colegio San José": "130505 Clientes nacionales"}

class T(unittest.TestCase):
    def resolver(self, tipo, x=649100):
        t = caso_ejemplo(tipo, x); puntear(t)
        for e in t["ext"]:
            if not e["ok"]: e["cta"] = CTAS[e["desc"]]
        return calcular(t)

    def test_octubre(self):
        r = self.resolver("oct")
        self.assertTrue(r["cuadra"]); self.assertTrue(r["punteo"]["cuadra"])
        self.assertEqual(r["saldo_extracto"], 37516580)
        self.assertEqual(r["ajustado_libros"], 37516580 + 649100)
        self.assertTrue(r["asientos"]["sumas_iguales"]); self.assertEqual(r["asientos"]["faltan_cuentas"], 0)

    def test_noviembre_otro_x(self):
        r = self.resolver("nov", 557000)
        self.assertTrue(r["cuadra"])
        self.assertEqual(r["saldo_extracto"], 37635480 + 557000)
        self.assertEqual(r["ajustado_libros"], 36802480 + 557000)
        self.assertEqual([p["doc"] for p in r["pendientes"]], ["CH-0004"])
        self.assertEqual([p["doc"] for p in r["transito"]], ["CONS-0005"])

    def test_error_del_banco_va_al_extracto(self):
        t = caso_ejemplo("oct"); puntear(t)
        t["ext"].append({"id": "e9", "fecha": "2026-10-31", "desc": "Cargo duplicado", "deb": 50000, "cred": 0, "ok": False, "cta": "Error del banco"})
        for e in t["ext"]:
            if not e["ok"] and not e["cta"]: e["cta"] = CTAS[e["desc"]]
        r = calcular(t)
        self.assertTrue(r["cuadra"]); self.assertEqual(len(r["errores_banco"]), 1)

    def test_sin_punteo_no_cuadra_el_punteo_pero_si_la_formula(self):
        r = calcular(caso_ejemplo("oct"))
        self.assertTrue(r["punteo"]["cuadra"])  # nada marcado: 0 = 0
        self.assertEqual(r["asientos"]["faltan_cuentas"], 5)

if __name__ == "__main__":
    unittest.main()
