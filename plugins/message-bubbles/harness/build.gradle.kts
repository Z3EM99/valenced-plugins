plugins {
    kotlin("jvm") version "2.4.10"
}

repositories { mavenCentral() }

dependencies {
    testImplementation(kotlin("test"))
}

// Compile the real BubbleGeometry.kt from the plugin source, so the harness tests shipped code, not a copy.
val syncGeometry by tasks.registering(Copy::class) {
    from(rootProject.file("../src/main/kotlin/com/z3em99/messagebubbles/BubbleGeometry.kt"))
    into(layout.buildDirectory.dir("generated/geometry"))
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
    sourceSets {
        named("test") {
            kotlin.srcDir(layout.buildDirectory.dir("generated/geometry"))
        }
    }
}

tasks.named("compileTestKotlin") { dependsOn(syncGeometry) }
tasks.withType<Test> { testLogging { events("passed", "failed", "skipped") } }
