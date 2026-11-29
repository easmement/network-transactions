package com.jvodev.networktransactions.repository;

import java.time.LocalDateTime;
import java.util.List;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.jvodev.networktransactions.domain.NetworkTransaction;

public interface NetworkTransactionRepository
        extends JpaRepository<NetworkTransaction, Long>, JpaSpecificationExecutor<NetworkTransaction> {

    @Override
    @EntityGraph(attributePaths = "client")
    Page<NetworkTransaction> findAll(Specification<NetworkTransaction> spec, Pageable pageable);

    /** Timestamps since {@code from}, optionally for one client; bucketed per hour in Java (portable across DBs). */
    @Query("select t.timestamp from NetworkTransaction t where t.timestamp >= :from "
            + "and (:clientId is null or t.client.id = :clientId)")
    List<LocalDateTime> findTimestampsSince(@Param("from") LocalDateTime from, @Param("clientId") Long clientId);

    @Query("select coalesce(sum(t.bytesSent + t.bytesReceived), 0) from NetworkTransaction t")
    long sumBytes();

    @Query("select coalesce(avg(t.latencyMs), 0) from NetworkTransaction t")
    double averageLatency();

    @Query("select count(t) from NetworkTransaction t "
            + "where t.status <> com.jvodev.networktransactions.domain.TransactionStatus.SUCCESS")
    long countFailures();

    /** Bulk delete; clears the persistence context so deleted rows can't be read back from its cache. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("delete from NetworkTransaction t where t.client.id = :clientId")
    int deleteByClientId(@Param("clientId") Long clientId);
}
