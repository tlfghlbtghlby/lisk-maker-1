plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("com.google.gms.google-services")
}

android {
    namespace = "com.mufakir.nativeapp"
    compileSdk = 34

    defaultConfig {
        // معرّف مختلف عن التطبيق الحالي (com.listmaker.pos) ليُثبَّت بجانبه دون أن يمسّه
        applicationId = "com.mufakir.nativeapp"
        minSdk = 26
        targetSdk = 34
        versionCode = (System.getenv("ANDROID_VERSION_CODE") ?: "1").toInt()
        versionName = "0.1." + (System.getenv("ANDROID_VERSION_CODE") ?: "1")
    }

    // توقيع ثابت لكل البناءات: يسمح بتثبيت كل تحديث فوق النسخة السابقة دون حذفها
    // (بدونه يولّد كل بناء على GitHub مفتاحاً جديداً فيرفضه الأندرويد كتحديث)
    signingConfigs {
        getByName("debug") {
            storeFile = file("../../android-signing/debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.09.00")
    implementation(composeBom)
    implementation(platform("com.google.firebase:firebase-bom:33.5.1"))
    implementation("com.google.firebase:firebase-messaging")
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    implementation("com.google.android.gms:play-services-code-scanner:16.1.0")
    implementation("androidx.print:print:1.0.0")
    implementation("com.google.zxing:core:3.5.3") // توليد رمز QR فقط، بلا اتصال بالشبكة
    implementation("androidx.activity:activity-compose:1.9.2")
    implementation("androidx.biometric:biometric:1.1.0")
    // fragment أحدث من النسخة القديمة التي يجلبها biometric: تلك تنهار عند طلب أذونات الكاميرا والصور
    implementation("androidx.fragment:fragment-ktx:1.8.5")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    debugImplementation("androidx.compose.ui:ui-tooling")
}
