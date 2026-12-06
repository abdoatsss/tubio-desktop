/**
 * Android TV entry point. Module order matters: the bridge must exist before the renderer's first effect runs.
 */
import './install'
import '../renderer/src/main'
