import Capacitor

/// The app's own plugins are not discovered through npm, so they are registered here.
class MuriBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(MuriAudioPlugin())
    }
}
