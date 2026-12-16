package io.murimusic.player;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import io.murimusic.player.audio.MuriAudioPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MuriAudioPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
