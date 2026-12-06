plugins {
    id("com.android.application")
}

android {
    namespace = "app.tubio.tv"
    compileSdk = 36

    defaultConfig {
        // Same id as the SmartTube-based Tubio so a release installs as an update over it.
        applicationId = "app.tubio"
        minSdk = 24
        targetSdk = 36
        versionCode = 200
        versionName = "2.0.0"
    }

    buildTypes {
        debug {
            // Installs next to the current Tubio instead of clashing with its signature.
            applicationIdSuffix = ".tv.debug"
            versionNameSuffix = "-debug"
        }
        release {
            isMinifyEnabled = false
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
