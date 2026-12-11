#!/usr/bin/env bash
set -euo pipefail
gradle_user_home="${GRADLE_USER_HOME:-$HOME/.gradle}"
init_dir="$gradle_user_home/init.d"
mkdir -p "$init_dir"
cat > "$init_dir/00-google-hosted-maven-central-mirror.gradle" <<'GRADLE'
import org.gradle.api.artifacts.repositories.MavenArtifactRepository

def replaceMavenCentral = { repositories ->
    def centralRepositories = repositories.findAll { repository ->
        repository instanceof MavenArtifactRepository &&
            (repository.url.toString().contains('repo.maven.apache.org') ||
             repository.url.toString().contains('repo1.maven.org'))
    }
    centralRepositories.each { repositories.remove(it) }
    if (!repositories.find { it.name == 'GoogleHostedMavenCentralMirror' }) {
        repositories.maven {
            name = 'GoogleHostedMavenCentralMirror'
            url = uri('https://maven-central.storage-download.googleapis.com/maven2/')
        }
    }
}

gradle.settingsEvaluated { settings ->
    replaceMavenCentral(settings.pluginManagement.repositories)
    // Kotlin DSL plugin marker artifacts are served by the Gradle Plugin Portal,
    // not the Maven Central mirror. Preserve this source explicitly.
    settings.pluginManagement.repositories.gradlePluginPortal()
    try {
        replaceMavenCentral(settings.dependencyResolutionManagement.repositories)
    } catch (Exception ignored) {
        // Older Gradle versions may not expose dependencyResolutionManagement.
    }
}

gradle.beforeProject { project ->
    replaceMavenCentral(project.buildscript.repositories)
}
GRADLE
echo "Configured Google-hosted Maven Central mirror for Gradle plugin and buildscript repositories."
