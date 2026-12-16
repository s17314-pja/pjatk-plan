plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "pl.pjatk.plan.demo"
    compileSdk = 36
    buildToolsVersion = "36.0.0"
    defaultConfig {
        applicationId = "pl.pjatk.plan.demo"
        minSdk = 26
        targetSdk = 36
        versionCode = 35
        versionName = "1.0.0-rc.3"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    // Production signing is supplied outside Git. Never silently fall back to a debug key.
    val releaseStore = System.getenv("PJATK_KEYSTORE")
    val releaseStorePassword = System.getenv("PJATK_STORE_PASSWORD")
    val releaseAlias = System.getenv("PJATK_KEY_ALIAS")
    val releaseKeyPassword = System.getenv("PJATK_KEY_PASSWORD")
    val productionSigning = if (listOf(releaseStore, releaseStorePassword, releaseAlias, releaseKeyPassword)
            .all { !it.isNullOrBlank() }) signingConfigs.create("production") {
        storeFile = file(releaseStore!!)
        storePassword = releaseStorePassword
        keyAlias = releaseAlias
        keyPassword = releaseKeyPassword
    } else null
    tasks.matching { it.name == "preReleaseBuild" }.configureEach {
        doFirst {
            check(productionSigning != null) {
                "Production signing is missing. Use tools/package-release.ps1 or supply all PJATK signing variables outside Git."
            }
        }
    }
    buildTypes {
        getByName("debug") {
            isCrunchPngs = true
            isDebuggable = true
            isMinifyEnabled = false
            isShrinkResources = false
            versionNameSuffix = "-debug"
        }
        create("diagnostic") {
            initWith(getByName("debug"))
            applicationIdSuffix = ".diagnostic"
            versionNameSuffix = "-diagnostic"
            matchingFallbacks += listOf("debug")
        }
        getByName("release") {
            isDebuggable = false
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = productionSigning
        }
        create("beta") {
            initWith(getByName("release"))
            // Transitional beta: existing installations can update without losing Keystore data.
            // The debug signing certificate does NOT make this build debuggable.
            signingConfig = signingConfigs.getByName("debug")
            matchingFallbacks += listOf("release")
        }
    }
    // Shared fixtures compile only into unit/instrumentation tests, never into an application APK.
    sourceSets {
        getByName("test").java.srcDir("src/sharedTest/java")
        getByName("androidTest").java.srcDir("src/sharedTest/java")
    }
    buildFeatures { compose = true; buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

dependencies {
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jsoup:jsoup:1.23.1")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.4")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.4")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
    testImplementation("com.squareup.okhttp3:okhttp-tls:4.12.0")
    implementation(platform("androidx.compose:compose-bom:2025.11.01"))
    implementation("androidx.activity:activity-compose:1.11.0")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-core")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation(platform("androidx.compose:compose-bom:2025.11.01"))
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test:runner:1.7.0")
    // Test-only compatibility fix for InputManager changes on Android 17 / API 37.
    androidTestImplementation("androidx.test.espresso:espresso-core:3.8.0-alpha04")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
}
