#!/usr/bin/env bash
set -euo pipefail

gradle_user_home="\${GRADLE_USER_HOME:-$HOME/.gradle}"
init_dir="$gradle_user_home/init.d"
mkdir -p "$init_dir"

cat > "$init_dir/00-google-hosted-maven-central-before-settings.gradle" <<'GRADLE'
def addGoogleMavenCentralMirror = { repositories ->
    if (!repositories.find { it.name == 'GoogleHostedMavenCentralMirror' }) {
        repositories.maven {
            name = 'GoogleHostedMavenCentralMirror'
            url = uri('https://maven-central.storage-download.googleapis.com/maven2/')
        }
    }
}

// The Foojay settings plugin resolves its transitive classpath while
// settings.gradle is evaluated. settingsEvaluated is too late for that phase.
gradle.beforeSettings { settings ->
    addGoogleMavenCentralMirror(settings.pluginManagement.repositories)
}

// Keep ordinary settings/project dependencies on the same read-only mirror.
gradle.settingsEvaluated { settings ->
    try {
        addGoogleMavenCentralMirror(settings.dependencyResolutionManagement.repositories)
    } catch (Exception ignored) {
        // Older Gradle versions may not expose dependencyResolutionManagement.
    }
}

gradle.beforeProject { project ->
    addGoogleMavenCentralMirror(project.buildscript.repositories)
    addGoogleMavenCentralMirror(project.repositories)
}
GRADLE

echo "Configured Google-hosted Maven Central mirror before settings plugin resolution."
