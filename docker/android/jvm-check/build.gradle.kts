// Runs the pure-Kotlin part of the Android engine (PlaybackQueue + its JUnit tests) on a plain JVM.
// It needs no Android SDK, so it can run without accepting the Android SDK license. It does NOT build the
// Android app: Media3, the service and the Capacitor plugin are only compiled by android-builder.
plugins { kotlin("jvm") version "2.2.20" }

repositories { mavenCentral() }

dependencies { testImplementation("junit:junit:4.13.2") }

kotlin { jvmToolchain(21) }

layout.buildDirectory = file("/tmp/build") // the project directory is mounted read-only

val androidSrc = "/src"

sourceSets {
    main { kotlin.srcDir("$androidSrc/main/java/io/murimusic/player/audio"); kotlin.include("PlaybackQueue.kt") }
    test { kotlin.srcDir("$androidSrc/test/java/io/murimusic/player/audio") }
}
