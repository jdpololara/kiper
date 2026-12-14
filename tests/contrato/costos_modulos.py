# Segunda parte de Costos: módulos que se instalan encima de app.py (perfiles, corregir_valores, mis_errores,
# clave_privada, aula_comun y conciliación). Lo ejecuta tests/contrato/costos.py al final, con F, N, comparar(), lite…
ap = lite.execute("select id from users where username='zz_ap'").fetchone()[0]
ej2 = lite.execute("select id, titulo from exercises where company_id=? order by id limit 1 offset 2", (cid,)).fetchone()  # mes 1
eid2, tit2 = ej2[0], ej2[1]
print(f'aprendiz {ap}, ejercicio de práctica {eid2}')

comparar('logout previo', 'POST', '/api/logout')
comparar('perfil sin sesión', 'GET', '/api/perfil')
comparar('miserrores sin sesión', 'GET', '/api/miserrores')
comparar('aula estado sin sesión', 'GET', '/api/aula/estado')

# ================================================================ instructor
comparar('login instructor (módulos)', 'POST', '/api/login', {'username': 'zz_instr', 'password': 'prueba-123'})
# ---- perfiles
comparar('perfil propio', 'GET', '/api/perfil')
comparar('perfil de otro', 'GET', '/api/perfil?u=ZZ_AP')
comparar('perfil correo malo', 'POST', '/api/perfil', {'u': 'zz_ap', 'datos': {'nombres': 'Ana', 'correo': 'no-es-correo'}})
comparar('perfil documento malo', 'POST', '/api/perfil', {'u': 'zz_ap', 'datos': {'nombres': 'Ana', 'documento': '1.0.2.3 x'}})
comparar('perfil guardar', 'POST', '/api/perfil', {'u': 'zz_ap', 'datos': {'nombres': ' Ana María ', 'apellidos': 'Prueba Uno', 'documento': '1.023.456 789',
          'correo': 'ANA@Correo.com', 'ficha': '2900111', 'grupo': 'G1', 'x': 'no', 'observaciones': 'o' * 1200}})
comparar('perfil de otro guardado', 'GET', '/api/perfil?u=zz_ap')
comparar('actividad sin nombre', 'POST', '/api/perfiles/actividades', {'nombre': ' '})
comparar('actividad nueva', 'POST', '/api/perfiles/actividades', {'nombre': 'Quiz 1', 'ficha': '2900111', 'fecha': '2026-12-01', 'descripcion': 'Primer quiz'})
act = sqlite3.connect(CMP + '/perfiles/perfiles.db').execute('select max(id) from actividades').fetchone()[0]
comparar('actividad editar', 'POST', f'/api/perfiles/actividades/{act}', {'nombre': 'Quiz 1b', 'ficha': '', 'fecha': '2026-12-02'})
comparar('nota actividad', 'POST', '/api/perfiles/nota', {'username': 'ZZ_AP', 'actividad_id': act, 'nota': '4,5'})
comparar('nota actividad inexistente', 'POST', '/api/perfiles/nota', {'username': 'zz_ap', 'actividad_id': 999999, 'nota': '3'})
comparar('ocultar', 'POST', '/api/perfiles/ocultar', {'username': 'zz_nuevo', 'oculto': True})
comparar('consolidado', 'GET', '/api/perfiles/consolidado')
comparar('excel consolidado', 'GET', '/api/perfiles/excel?ficha=2900111', zip_=True)
comparar('excel consolidado todos', 'GET', '/api/perfiles/excel?ocultos=1', zip_=True)
comparar('nota borrar', 'POST', '/api/perfiles/nota', {'username': 'zz_ap', 'actividad_id': act, 'nota': ''})
comparar('actividad borrar', 'POST', f'/api/perfiles/actividades/{act}', {'borrar': True})

# ---- prácticas cerradas, correcciones y «Mis errores» del instructor
comparar('prácticas cerradas', 'GET', '/api/instructor/practicas_cerradas')
comparar('cerrar práctica sin nombre', 'PUT', '/api/instructor/practicas_cerradas', {'titulo': ' '})
comparar('cerrar práctica', 'PUT', '/api/instructor/practicas_cerradas', {'titulo': tit2, 'cerrada': True})
comparar('revisión sin la cerrada', 'GET', '/api/revision')
comparar('miserrores instr sin uid', 'GET', '/api/miserrores')
comparar('miserrores instr', 'GET', f'/api/miserrores?uid={ap}')
comparar('abrir práctica', 'PUT', '/api/instructor/practicas_cerradas', {'titulo': tit2, 'cerrada': False})
comparar('correcciones', 'GET', '/api/instructor/correcciones')
comparar('correcciones config mala', 'PUT', '/api/instructor/correcciones/config', {'company_id': cid, 'limite': 'abc'})
comparar('correcciones config', 'PUT', '/api/instructor/correcciones/config', {'company_id': cid, 'limite': '2', 'ver_correcto': 'si'})
comparar('correcciones config aprendiz', 'PUT', '/api/instructor/correcciones/config', {'company_id': cid, 'user_id': ap, 'limite': 'sin', 'ver_correcto': 'heredar'})
comparar('correcciones extra', 'POST', '/api/instructor/correcciones/extra', {'user_id': ap, 'exercise_id': eid2, 'n': 2})
comparar('correcciones reiniciar', 'POST', '/api/instructor/correcciones/extra', {'user_id': ap, 'reiniciar': True})
comparar('correcciones extra sin aprendiz', 'POST', '/api/instructor/correcciones/extra', {'user_id': 999999})
comparar('correcciones después', 'GET', '/api/instructor/correcciones')
comparar('instr corrige valores ajeno', 'PUT', f'/api/instructor/respuestas/{eid2}/{uid_nuevo}', {'cambios': {'a': '1'}})
comparar('instr corrige valores', 'PUT', f'/api/instructor/respuestas/{eid2}/{ap}', {'cambios': {'k1': ' 1.500 ', 'k2': None, 'k3': 7}, 'etiquetas': {'k1': 'Costo'}, 'correctas': 1, 'total': 3})
comparar('instr corrige valores sin cambios', 'PUT', f'/api/instructor/respuestas/{eid2}/{ap}', {'cambios': {'k1': '1.500'}})
comparar('instr miserrores guardar', 'PUT', f'/api/miserrores/{eid2}', {'uid': ap, 'cambios': {'k1': '1.600', 'k4': '2'}, 'correctas': 2, 'total': 3})
comparar('candados instr', 'GET', f'/api/ejercicios/{eid2}/candados')

# ---- clave en el servidor
comparar('cargar clave', 'PUT', f'/api/empresas/{cid}/claves', {'claves': {'mes1': {'data': {'unidades': 100, 'tasa': 1.5, 'lista': [3, 2.50], 'txt': 'añ'}, 'fuente': 'Excel'}}})
comparar('claves pendientes', 'GET', '/api/claves_res/pendientes')
h = F.req('GET', '/api/claves_res/pendientes')[1]['pendientes']
pasos = [{'n': 1, 'titulo': 'Unidades', 'items': [{'key': 'k1', 'label': 'Costo', 'v': 1600, 'v0': 1600, 'v2': 1600.0, 'kind': 'money'},
                                                   {'key': 'k4', 'v': 2.5, 'kind': 'num'}, {'key': 'k5', 'label': 'Vacía', 'v': 10}]},
         {'n': 2, 'titulo': 'Sin items', 'items': []}]
comparar('guardar claves_res', 'PUT', '/api/claves_res', {'lista': [dict(x, pasos=pasos) for x in h] + [{'cid': 'x'}, {'ref': 'sin cid'}]})
comparar('claves pendientes después', 'GET', '/api/claves_res/pendientes')
comparar('miserrores instr con clave', 'GET', f'/api/miserrores?uid={ap}')

# ---- aula: notas, prácticas, talleres
comparar('aula estado instr', 'GET', '/api/aula/estado')
comparar('aula notas instr', 'GET', '/api/aula/notas')
comparar('notas config mala', 'POST', '/api/aula/notas/config', {'escala': 'cinco'})
comparar('notas config fuera', 'POST', '/api/aula/notas/config', {'aprobado_desde': 9})
comparar('notas config', 'POST', '/api/aula/notas/config', {'escala': '10', 'aprobado_desde': '6,5', 'modo': 'pesos', 'peso_conceptos': 40})
comparar('notas actividad', 'POST', '/api/aula/notas/actividad', {'ref': 'c_mes1', 'peso': '2,5', 'incluir': 1})
comparar('notas actividad excluir', 'POST', '/api/aula/notas/actividad', {'ref': 'c_mes2', 'incluir': 0})
comparar('nota manual fuera', 'POST', '/api/aula/notas/manual', {'ref': 'c_mes1', 'username': 'zz_ap', 'nota': '11'})
comparar('nota manual', 'POST', '/api/aula/notas/manual', {'ref': 'c_mes1', 'username': 'ZZ_AP', 'nota': '7,5', 'comentario': 'Bien'})
comparar('práctica estado mala', 'POST', '/api/aula/practicas/estado', {'ref': 'x y'})
comparar('desactivar práctica', 'POST', '/api/aula/practicas/estado', {'ref': 'c_mes2', 'activa': False, 'titulo': 'Mes 2'})
taller_pdf = b'%PDF-1.4\n' + b'contenido de prueba ' * 20
comparar('taller sin título', 'POST', '/api/aula/talleres', {'titulo': ''}, files={'archivo': ('guia.pdf', taller_pdf)})
comparar('taller archivo malo', 'POST', '/api/aula/talleres', {'titulo': 'Guía'}, files={'archivo': ('virus.exe', b'MZ')})
comparar('taller crear', 'POST', '/api/aula/talleres', {'titulo': 'Guía mes 1', 'descripcion': 'Lea la guía', 'ejercicio_ref': 'c_mes1', 'recibe_entregas': '1',
                                                        'fecha_limite': '2026-12-01T18:00', 'mostrar_al_entrar': 'on', 'publicado': 'true'}, files={'archivo': ('Guía 1.pdf', taller_pdf)})
tid = sqlite3.connect(CMP + '/aula/aula.db').execute('select max(id) from talleres').fetchone()[0]
comparar('taller repetido', 'POST', '/api/aula/talleres', {'titulo': 'Otra', 'ejercicio_ref': 'c_mes1'}, files={'archivo': ('a.txt', b'hola')})
comparar('taller suelto', 'POST', '/api/aula/talleres', {'titulo': 'Lectura', 'recibe_entregas': '1', 'publicado': '1'}, files={'nada': ('a.txt', b'x')})
comparar('taller editar', 'POST', '/api/aula/talleres', {'id': str(tid), 'titulo': 'Guía mes 1 (v2)', 'ejercicio_ref': 'c_mes1', 'recibe_entregas': '1',
                                                         'publicado': '1', 'mostrar_al_entrar': '1', 'volver_a_mostrar': '1'}, files={'nada': ('a.txt', b'x')})
comparar('taller editar inexistente', 'POST', '/api/aula/talleres', {'id': '999999', 'titulo': 'x'}, files={'nada': ('a.txt', b'x')})
comparar('talleres instr', 'GET', '/api/aula/talleres')
aid = sqlite3.connect(CMP + '/aula/aula.db').execute('select archivo_id from talleres where id=?', (tid,)).fetchone()[0]
comparar('archivo del taller', 'GET', f'/api/aula/archivo/{aid}', binario=True)
comparar('archivo del taller (ver)', 'GET', f'/api/aula/archivo/{aid}?ver=1', binario=True)
comparar('archivo inexistente', 'GET', '/api/aula/archivo/999999')
comparar('vocabulario', 'POST', '/api/aula/vocabulario', {'preset': 'otra', 'terminos': {'aprendiz': ' alumno ', 'nada': 'x', 'ficha': ''}})
comparar('estado con vocabulario', 'GET', '/api/aula/estado')
comparar('vocabulario sena', 'POST', '/api/aula/vocabulario', {'preset': 'raro'})
comparar('espacio', 'GET', '/api/aula/espacio', solo_estado=True)  # Flask mide la carpeta; Next suma la tabla de archivos

# ---- prácticas de Costos (crear, listar, borrar)
comparar('prácticas costos', 'GET', '/api/aula/costos/practicas')
comparar('crear práctica sin nombre', 'POST', '/api/aula/costos/practicas', {'titulo': 'ab'})
comparar('crear práctica sin tipo', 'POST', '/api/aula/costos/practicas', {'titulo': 'Práctica X', 'empresas': [cid]})
comparar('crear práctica sin empresas', 'POST', '/api/aula/costos/practicas', {'titulo': 'Práctica X', 'tipo': 'abc'})
comparar('crear práctica banco malo', 'POST', '/api/aula/costos/practicas', {'titulo': 'Práctica X', 'fuente': {'clase': 'banco', 'id': 999999}, 'empresas': [cid]})
comparar('crear práctica copia', 'POST', '/api/aula/costos/practicas', {'titulo': 'Copia mes 1', 'ref': 'c_copia1', 'fuente': {'clase': 'ejercicio', 'id': eid2},
                                                                     'empresas': [cid, otra, '999999', 'x']})
comparar('crear práctica repetida', 'POST', '/api/aula/costos/practicas', {'titulo': 'Copia mes 1', 'ref': 'c_copia1', 'tipo': 'abc', 'empresas': [cid]})
comparar('prácticas costos después', 'GET', '/api/aula/costos/practicas')
comparar('borrar fábrica', 'POST', '/api/aula/costos/practicas/borrar', {'ref': 'c_fabrica'})
comparar('borrar práctica', 'POST', '/api/aula/costos/practicas/borrar', {'ref': 'c_copia1', 'ejercicios': []})
comparar('logout instr módulos', 'POST', '/api/logout')

# ================================================================ aprendiz
comparar('login aprendiz (módulos)', 'POST', '/api/login', {'username': 'zz_ap', 'password': 'prueba-123'})
for r in ['/api/tablero', '/api/evaluacion', f'/api/empresas/{cid}']:
    comparar('aprendiz sin desactivadas', 'GET', r)
comparar('abrir desactivada', 'GET', f'/api/ejercicios/{lite.execute("select id from exercises where company_id=? and data like ? limit 1", (cid, "%mes2%")).fetchone()[0]}')
comparar('crear desactivada', 'POST', f'/api/empresas/{cid}/ejercicios', {'tipo': 'procesos', 'data': {'curso_ref': 'mes2'}})
comparar('perfil aprendiz', 'GET', '/api/perfil')
comparar('perfil de otro (aprendiz)', 'GET', '/api/perfil?u=zz_instr')
comparar('consolidado aprendiz', 'GET', '/api/perfiles/consolidado')
comparar('miserrores aprendiz', 'GET', '/api/miserrores')
comparar('miserrores guardar', 'PUT', f'/api/miserrores/{eid2}', {'cambios': {'k1': '1.601', 'k5': '9'}, 'etiquetas': {'k5': 'Vacía'}, 'correctas': 1, 'total': 3})
comparar('miserrores guardar ajeno', 'PUT', f'/api/miserrores/{lite.execute("select id from exercises where company_id=? limit 1", (otra,)).fetchone()[0]}', {'cambios': {'a': 1}})
comparar('comprobar', 'POST', f'/api/miserrores/{eid2}/comprobar', {'valores': {'k1': '1.600,4', 'k4': '2,5', 'k5': '', 'zz': '1'}})
comparar('comprobar sin clave', 'POST', f'/api/miserrores/{eid}/comprobar', {'valores': {'a': 1}})
comparar('candados aprendiz', 'GET', f'/api/ejercicios/{eid2}/candados')
comparar('respuestas aprendiz', 'PUT', f'/api/ejercicios/{eid2}/respuestas', {'data': {'k1': '1600', 'k6': 3, 'k7': ''}, 'correctas': 3, 'total': 3})
comparar('miserrores aprendiz después', 'GET', '/api/miserrores')
comparar('aula estado aprendiz', 'GET', '/api/aula/estado')
comparar('aula notas aprendiz', 'GET', '/api/aula/notas')
comparar('talleres aprendiz', 'GET', '/api/aula/talleres')
comparar('visto', 'POST', f'/api/aula/talleres/{tid}/visto')
comparar('archivo aprendiz', 'GET', f'/api/aula/archivo/{aid}', binario=True)
comparar('entregar vacío', 'POST', f'/api/aula/entregas/{tid}', {'comentario': ''}, files={'nada': ('a.txt', b'x')})
comparar('entregar', 'POST', f'/api/aula/entregas/{tid}', {'comentario': 'Mi entrega'}, files={'archivo': ('Informe Ana.xlsx', b'PK' + b'1' * 300)})
ent = sqlite3.connect(CMP + '/aula/aula.db').execute('select max(id) from entregas').fetchone()[0]
comparar('entregar otra vez', 'POST', f'/api/aula/entregas/{tid}', {'comentario': ''}, files={'archivo': ('Informe Ana.xlsx', b'PK' + b'2' * 300)})
comparar('quitar archivo', 'POST', f'/api/aula/entregas/archivo/{ent}/quitar')
comparar('entregas instr (aprendiz)', 'GET', f'/api/aula/entregas/{tid}')
comparar('aula notas config (aprendiz)', 'POST', '/api/aula/notas/config', {'escala': 5})
comparar('logout aprendiz módulos', 'POST', '/api/logout')

# ================================================================ instructor califica
comparar('login instructor 2', 'POST', '/api/login', {'username': 'zz_instr', 'password': 'prueba-123'})
comparar('entregas', 'GET', f'/api/aula/entregas/{tid}')
comparar('nota conceptos', 'POST', '/api/aula/notas/manual', {'ref': f't{tid}', 'username': 'zz_ap', 'nota': 9})
comparar('notas con conceptos', 'GET', '/api/aula/notas')
comparar('notas excel', 'GET', '/api/aula/notas.xlsx', zip_=True)
comparar('entregas en zip', 'GET', f'/api/aula/entregas/{tid}/todo.zip', zip_=True)
comparar('devolver', 'POST', f'/api/aula/entregas/{tid}/devolver', {'username': 'ZZ_AP', 'comentario': 'Corrija la hoja 2'})
comparar('estado tras devolver', 'GET', '/api/aula/estado')
comparar('borrar taller', 'POST', f'/api/aula/talleres/{tid}/borrar')
comparar('activar práctica', 'POST', '/api/aula/practicas/estado', {'ref': 'c_mes2', 'activa': True})
comparar('nota manual borrar', 'POST', '/api/aula/notas/manual', {'ref': 'c_mes1', 'username': 'zz_ap', 'nota': '', 'comentario': ''})

# ---- conciliación bancaria
comparar('conciliación panel', 'GET', '/conciliacion/instructor', html=True)
comparar('conciliación activar', 'POST', '/conciliacion/instructor/permiso', {'usuario_id': str(ap), 'activo': '1'}, files={'nada': ('a.txt', b'x')}, solo_estado=True)
comparar('conciliación ver vacío', 'GET', f'/conciliacion/instructor/ver/{ap}', solo_estado=True)
comparar('logout instr 2', 'POST', '/api/logout')
comparar('login aprendiz conciliación', 'POST', '/api/login', {'username': 'zz_ap', 'password': 'prueba-123'})
comparar('conciliación página', 'GET', '/conciliacion/', html=True, ruta_next='/conciliacion')
comparar('conciliación trabajo vacío', 'GET', '/conciliacion/api/trabajo')
trabajo = {'empresa': 'Panadería <Ana>', 'periodo': 'Octubre', 'elaboro': 'Ana', 'libroIni': 35000000, 'extIni': '35000000',
           'libro': [{'id': 'l1', 'doc': 'CONS-1', 'deb': 1800000, 'cred': 0, 'ok': True}, {'id': 'l2', 'doc': 'CH-0004', 'deb': 0, 'cred': 1428000, 'ok': False},
                     {'id': 'l3', 'doc': 'CONS-2', 'deb': 649100.5, 'cred': 0, 'ok': False, 'prev': False}],
           'ext': [{'id': 'e1', 'desc': 'Consignación', 'deb': 0, 'cred': 1800000, 'ok': True}, {'id': 'e2', 'desc': 'Cuota de manejo', 'deb': 18000, 'cred': 0, 'cta': '530505'},
                   {'id': 'e3', 'desc': 'Intereses', 'deb': 0, 'cred': 12000, 'cta': ''}, {'id': 'e4', 'desc': 'Error del banco', 'deb': 500, 'cred': 0, 'cta': 'Error banco'}]}
comparar('conciliación guardar malo', 'PUT', '/conciliacion/api/trabajo', {'libro': 'x'}, solo_estado=True)
comparar('conciliación guardar', 'PUT', '/conciliacion/api/trabajo', trabajo)
comparar('conciliación trabajo', 'GET', '/conciliacion/api/trabajo')
comparar('conciliación panel (aprendiz)', 'GET', '/conciliacion/instructor', solo_estado=True)
comparar('logout aprendiz conciliación', 'POST', '/api/logout')
comparar('login instructor 3', 'POST', '/api/login', {'username': 'zz_instr', 'password': 'prueba-123'})
comparar('conciliación panel con trabajo', 'GET', '/conciliacion/instructor', html=True)
comparar('conciliación detalle', 'GET', f'/conciliacion/instructor/ver/{ap}', html=True)
comparar('logout final', 'POST', '/api/logout')
