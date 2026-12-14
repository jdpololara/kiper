/** perfiles.instalar(app, current_user, "costos") */
import { instalarPerfiles } from '@/lib/comun/perfiles';
import { app, currentUser } from './base';

instalarPerfiles(app, currentUser, 'costos');
