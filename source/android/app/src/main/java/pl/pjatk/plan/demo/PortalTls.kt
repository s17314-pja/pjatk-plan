package pl.pjatk.plan.demo

import android.net.http.X509TrustManagerExtensions
import okhttp3.OkHttpClient
import java.security.KeyStore
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import javax.net.ssl.*

/**
 * Supplies a missing CROSS certificate, never a new trust anchor.
 * Both paths delegate all validation to the existing platform trust manager.
 */
internal class SupplementalChainTrustManager(
    private val platform: X509TrustManager,
    private val bridge: X509Certificate,
    private val hostCheck: ((Array<X509Certificate>, String, String) -> List<X509Certificate>)? = null,
) : X509TrustManager {
    override fun getAcceptedIssuers(): Array<X509Certificate> = platform.acceptedIssuers
    override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) =
        platform.checkClientTrusted(chain, authType)
    private fun augmented(chain: Array<X509Certificate>): Array<X509Certificate>? {
        if (chain.isEmpty()) return null
        // A self-signed 2021 root sent by a server is not the path back to the older root.
        val shortened = chain.filterNot {
            it.subjectX500Principal == bridge.subjectX500Principal &&
                it.publicKey.encoded.contentEquals(bridge.publicKey.encoded)
        }
        val tail = shortened.lastOrNull() ?: return null
        if (tail.issuerX500Principal != bridge.subjectX500Principal) return null
        try { tail.verify(bridge.publicKey) } catch (_: Exception) { return null }
        bridge.checkValidity()
        return (shortened + bridge).toTypedArray()
    }
    private fun <T> validated(chain: Array<X509Certificate>, check: (Array<X509Certificate>) -> T): T {
        try { return check(chain) }
        catch (original: CertificateException) {
            val extended = augmented(chain) ?: throw original
            return check(extended)
        }
    }
    override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {
        validated(chain) { platform.checkServerTrusted(it, authType) }
    }
    // Android/OkHttp uses this hostname-aware method via X509TrustManagerExtensions.
    @Suppress("unused")
    fun checkServerTrusted(chain: Array<X509Certificate>, authType: String, host: String): List<X509Certificate> {
        val check = hostCheck
        return if (check != null) validated(chain) { check(it, authType, host) }
        else { checkServerTrusted(chain, authType); chain.toList() }
    }
}

internal object PortalTls {
    const val BRIDGE_SHA256 = "50e27f90eb6af495b0e6eeb655cc89444c27d3c95b6823fa02abdc95f1636ae1"
    fun bridge(): X509Certificate {
        val stream = requireNotNull(PortalTls::class.java.classLoader?.getResourceAsStream("tls/harica-2021-ecc-cross.pem"))
        val cert = stream.use { CertificateFactory.getInstance("X.509").generateCertificate(it) as X509Certificate }
        val digest = MessageDigest.getInstance("SHA-256").digest(cert.encoded)
            .joinToString("") { "%02x".format(it.toInt() and 255) }
        require(digest == BRIDGE_SHA256 && cert.basicConstraints >= 0)
        return cert
    }
    fun wrap(platform: X509TrustManager): SupplementalChainTrustManager {
        val extension = X509TrustManagerExtensions(platform)
        return SupplementalChainTrustManager(platform, bridge()) { chain, authType, host ->
            extension.checkServerTrusted(chain, authType, host)
        }
    }
    fun configure(builder: OkHttpClient.Builder): OkHttpClient.Builder {
        try {
            val factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
            factory.init(null as KeyStore?)
            val platform = factory.trustManagers.filterIsInstance<X509TrustManager>().single()
            val wrapper = wrap(platform)
            val context = SSLContext.getInstance("TLS")
            context.init(null, arrayOf(wrapper), null)
            return builder.sslSocketFactory(context.socketFactory, wrapper)
        } catch (_: Exception) {
            throw PlanException("Nie można przygotować bezpiecznego połączenia [TLS_CONFIG].")
        }
    }
}
