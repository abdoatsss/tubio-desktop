import java.util.Properties

plugins {
    id("com.android.application")
}

// Release key: the same private Tubio key as the SmartTube-based app, so 2.0 installs as an update over 1.0.x.
// From tv/android/keystore.properties (gitignored; storeFile relative to tv/android) or TUBIO_* environment
// variables (CI secrets), like the old app.
val keystoreProps = Properties().apply {
    val file = rootProject.file("keystore.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}
fun releaseValue(env: String, prop: String): String? = System.getenv(env) ?: keystoreProps.getProperty(prop)
val releaseStoreFile = releaseValue("TUBIO_KEYSTORE_FILE", "storeFile")
val releaseStorePassword = releaseValue("TUBIO_KEYSTORE_PASSWORD", "storePassword")
val releaseKeyAlias = releaseValue("TUBIO_KEY_ALIAS", "keyAlias")
val releaseKeyPassword = releaseValue("TUBIO_KEY_PASSWORD", "keyPassword")
val hasReleaseKey = listOf(releaseStoreFile, releaseStorePassword, releaseKeyAlias, releaseKeyPassword).all { !it.isNullOrBlank() }

android {
    namespace = "app.tubio.tv"
    compileSdk = 36

    defaultConfig {
        // Same id as the SmartTube-based Tubio so a release installs as an update over it.
        applicationId = "app.tubio"
        minSdk = 24
        targetSdk = 36
        versionCode = 3000 // above the SmartTube-based Tubio (2481), so it installs as an update
        versionName = "2.0.0"
    }

    signingConfigs {
        if (hasReleaseKey) {
            create("release") {
                storeFile = rootProject.file(releaseStoreFile!!)
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        debug {
            // Installs next to the current Tubio instead of clashing with its signature.
            applicationIdSuffix = ".tv.debug"
            versionNameSuffix = "-debug"
        }
        release {
            isMinifyEnabled = false
            if (hasReleaseKey) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = true
    }

    androidResources {
        // The web bundle is served as-is; don't let aapt compress or skip any of it.
        noCompress += listOf("js", "css", "html", "svg", "woff2", "wasm")
        ignoreAssetsPattern = "!.svn:!.git:!.ds_store:!*.scc:!CVS:!thumbs.db:!picasa.ini:!*~"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.activity:activity:1.12.3")
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("androidx.sqlite:sqlite-bundled:2.6.2")
}
