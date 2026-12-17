set -euo pipefail
export PATH="$ANDROID_HOME/build-tools/35.0.0:$PATH"
jar="$ANDROID_HOME/platforms/android-35/android.jar"
mkdir -p lib/arm64-v8a classes
curl -fsSL https://repo.maven.apache.org/maven2/com/microsoft/onnxruntime/onnxruntime-android/1.22.0/onnxruntime-android-1.22.0.aar -o ort.zip
unzip -q ort.zip classes.jar 'jni/arm64-v8a/*'
cp jni/arm64-v8a/*.so lib/arm64-v8a/
cat > AndroidManifest.xml <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="es.cuaderno.pixel" android:versionCode="1" android:versionName="0.1">
 <uses-sdk android:minSdkVersion="33" android:targetSdkVersion="35"/>
 <application android:allowBackup="false" android:label="Campo · BioCLIP" android:theme="@android:style/Theme.Material.Light.NoActionBar" android:extractNativeLibs="true">
 <activity android:name=".Campo" android:screenOrientation="portrait" android:exported="true">
 <intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter>
 </activity></application>
</manifest>
XML
javac -source 11 -target 11 -cp "$jar:classes.jar" -d classes Campo.java Buscar.java
d8 --min-api 33 --lib "$jar" classes.jar classes/es/cuaderno/pixel/*.class
aapt2 link -I "$jar" --manifest AndroidManifest.xml -o base.apk
zip -q -0 -r base.apk classes.dex lib assets
zipalign -P 16 -f 4 base.apk aligned.apk
keytool -genkeypair -alias prueba -keystore test.jks -storepass android -keypass android -dname "CN=Cuaderno experimental" -keyalg RSA -validity 365
apksigner sign --ks test.jks --ks-pass pass:android --out Campo.apk aligned.apk
apksigner verify --verbose Campo.apk
aapt dump badging Campo.apk | head -15 || true
sha256sum Campo.apk
